-- Run after inventory_management_access.sql as the database owner.
begin;

-- Keep the checkout shelf as the equipment's reference while a loan is open.
-- Closing the final loan and placing the equipment are one operation.
create or replace function public.inventory_finish_return(
  p_transaction_id uuid, p_unit_id uuid, p_condition text, p_destination_shelf_id uuid, p_reason text
) returns boolean language plpgsql set search_path = '' as $$
declare
  unit_id_to_return uuid := p_unit_id;
  source_id uuid;
  lab_id uuid;
  destination public.shelves;
  equipment public.inventory_units;
  loan public.transactions;
  next_status public.unit_status;
  next_number integer;
  movement_note text;
  previous_note text := coalesce(current_setting('inventoscan.movement_notes',true),'');
begin
  if p_condition is null or p_condition not in ('good','damaged') then
    raise exception 'Choose good or damaged condition';
  end if;
  if p_transaction_id is not null then
    select t.unit_id into unit_id_to_return from public.transactions t where t.id=p_transaction_id;
  end if;
  select u.shelf_id,s.laboratory_id into source_id,lab_id
    from public.inventory_units u join public.shelves s on s.id=u.shelf_id
    where u.id=unit_id_to_return;
  if not found then raise exception 'Equipment or loan not found'; end if;
  perform public.inventory_require_action_access(lab_id,'operate');

  -- Match stock operations by locking shelves in ID order before the unit.
  perform 1 from public.shelves
    where laboratory_id=lab_id and id in (source_id,coalesce(p_destination_shelf_id,source_id))
    order by id for update;
  select * into destination from public.shelves
    where id=coalesce(p_destination_shelf_id,source_id) and laboratory_id=lab_id and status='active';
  if not found then raise exception 'Choose an active return shelf in this laboratory'; end if;
  select * into equipment from public.inventory_units where id=unit_id_to_return for update;
  if not found or equipment.retired_at is not null or equipment.inventory_kind<>'equipment' then
    raise exception 'Equipment unit not found or removed';
  end if;
  if equipment.shelf_id<>source_id then raise exception 'The equipment shelf changed. Refresh and try again'; end if;

  if p_transaction_id is not null then
    select * into loan from public.transactions where id=p_transaction_id for update;
    if not found or loan.returned_at is not null or loan.unit_id is distinct from equipment.id
      or loan.laboratory_id is distinct from lab_id then
      raise exception 'Transaction not found or already returned';
    end if;
    update public.transactions set returned_at=now(),return_status='returned',
      return_condition=p_condition::public.unit_condition,returned_by=public.inventory_actor()
      where id=loan.id;
    if not found then raise exception 'Could not update the loan record'; end if;
    movement_note := 'Equipment return recorded';
  else
    if equipment.status<>'borrowed' then raise exception 'The unit status already changed. Refresh the inventory'; end if;
    if nullif(trim(p_reason),'') is null or length(p_reason)>1000 then
      raise exception 'Enter a return confirmation reason within 1000 characters';
    end if;
    movement_note := 'Confirmed physical return with no active loan: '||trim(p_reason);
  end if;

  -- Legacy equipment can have several open loans. Placement waits for the final one.
  if exists(select 1 from public.transactions where unit_id=equipment.id and returned_at is null) then
    if p_transaction_id is null then raise exception 'This unit still has an active loan. Record its return first'; end if;
    next_status := 'borrowed';
    destination.id := source_id;
  elsif p_condition='damaged' then next_status := 'under_maintenance';
  else next_status := 'available';
  end if;

  next_number := equipment.unit_number;
  if destination.id<>source_id then
    update public.shelves set next_unit_number=greatest(next_unit_number,
      coalesce((select max(unit_number)+1 from public.inventory_units where shelf_id=source_id),1)) where id=source_id;
    select greatest(destination.next_unit_number,coalesce(max(unit_number)+1,1)) into next_number
      from public.inventory_units where shelf_id=destination.id;
    update public.shelves set next_unit_number=next_number+1 where id=destination.id;
  end if;
  perform set_config('inventoscan.movement_notes',movement_note,true);
  update public.inventory_units set shelf_id=destination.id,unit_number=next_number,
    status=next_status,condition=p_condition::public.unit_condition where id=equipment.id;
  if not found then raise exception 'Could not place the returned equipment'; end if;
  perform set_config('inventoscan.movement_notes',previous_note,true);
  return next_status<>'borrowed';
end $$;

create or replace function public.inventory_return(p_transaction_id uuid,p_condition text,p_destination_shelf_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select public.inventory_finish_return(p_transaction_id,null,p_condition,p_destination_shelf_id,null);
$$;

create or replace function public.inventory_return(p_transaction_id uuid,p_condition text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventory_return(p_transaction_id,p_condition,null);
end $$;

create or replace function public.inventory_reconcile_return(p_unit_id uuid,p_condition text,p_reason text,p_destination_shelf_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select public.inventory_finish_return(null,p_unit_id,p_condition,p_destination_shelf_id,p_reason);
$$;

create or replace function public.inventory_reconcile_return(p_unit_id uuid,p_condition text,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventory_reconcile_return(p_unit_id,p_condition,p_reason,null);
end $$;

revoke all on function public.inventory_finish_return(uuid,uuid,text,uuid,text) from public,anon,authenticated;
revoke all on function public.inventory_return(uuid,text,uuid),public.inventory_return(uuid,text),
  public.inventory_reconcile_return(uuid,text,text,uuid),public.inventory_reconcile_return(uuid,text,text) from public,anon,authenticated;
grant execute on function public.inventory_return(uuid,text,uuid),public.inventory_return(uuid,text),
  public.inventory_reconcile_return(uuid,text,text,uuid),public.inventory_reconcile_return(uuid,text,text) to authenticated;

-- A return to a different shelf records one stock-in at the new shelf.
create or replace function public.record_inventory_movement() returns trigger
language plpgsql security invoker set search_path=public as $$
declare movement_direction text; movement_reason text; movement_notes text; movement_quantity integer;
begin
  movement_notes := coalesce(nullif(current_setting('inventoscan.movement_notes',true),''),new.comment);
  if new.inventory_kind='consumable' then
    if TG_OP='INSERT' then
      movement_quantity:=new.quantity; movement_direction:='in'; movement_reason:='Received stock';
    elsif new.quantity is distinct from old.quantity then
      movement_quantity:=abs(new.quantity-old.quantity);
      movement_direction:=case when new.quantity>old.quantity then 'in' else 'out' end;
      movement_reason:=case when new.quantity>old.quantity then 'Received stock' else 'Issued consumables' end;
    elsif new.status is distinct from old.status or new.condition is distinct from old.condition then
      movement_quantity:=greatest(new.quantity,1); movement_direction:='adjustment'; movement_reason:='Condition / status update';
    else return new;
    end if;
    if movement_quantity>0 then
      insert into public.stock_movements(shelf_id,unit_id,unit_number,direction,reason,quantity,actor,notes)
        values(new.shelf_id,new.id,new.consumable_number,movement_direction,movement_reason,movement_quantity,public.inventory_actor(),movement_notes);
    end if;
    return new;
  end if;
  if TG_OP='INSERT' then
    movement_direction := 'in'; movement_reason := 'Received stock';
  elsif old.status='borrowed' and new.status<>'borrowed' then
    movement_direction := 'in'; movement_reason := 'Return';
  elsif new.shelf_id is distinct from old.shelf_id then
    insert into public.stock_movements(shelf_id,unit_id,unit_number,direction,reason,actor,notes) values
      (old.shelf_id,new.id,old.unit_number,'out','Transfer out',public.inventory_actor(),movement_notes),
      (new.shelf_id,new.id,new.unit_number,'in','Transfer in',public.inventory_actor(),movement_notes);
    return new;
  elsif new.retired_at is distinct from old.retired_at and new.retired_at is not null then
    movement_direction := 'out'; movement_reason := 'Removed stock';
  elsif new.status is distinct from old.status and new.status='borrowed' then
    movement_direction := 'out'; movement_reason := 'Checkout';
  elsif new.status is distinct from old.status or new.condition is distinct from old.condition then
    movement_direction := 'adjustment'; movement_reason := 'Condition / status update';
  else return new;
  end if;
  insert into public.stock_movements(shelf_id,unit_id,unit_number,direction,reason,actor,notes)
    values(new.shelf_id,new.id,new.unit_number,movement_direction,movement_reason,public.inventory_actor(),movement_notes);
  return new;
end $$;

notify pgrst, 'reload schema';
commit;
