-- Run after inventory_return_shelf.sql. Safe to rerun.
begin;

alter table public.inventory_units add column if not exists details_version integer not null default 0;

create or replace function public.inventory_edit_shelf_item(
  p_shelf_id uuid, p_unit_id uuid, p_edit_version integer, p_original_quantity integer,
  p_item_name text, p_inventory_kind text, p_quantity integer, p_description text
) returns void language plpgsql security invoker set search_path = public as $$
declare
  selected_shelf public.shelves;
  selected_unit public.inventory_units;
  stock_ids uuid[];
  usable_stock_id uuid;
  current_quantity bigint;
  quantity_change integer;
  new_name text := trim(p_item_name);
  new_description text := trim(coalesce(p_description, ''));
begin
  if new_name is null or length(new_name) not between 1 and 120 then
    raise exception 'Enter an item name from 1 to 120 characters';
  end if;
  if length(new_description)>1000 then raise exception 'Keep the description within 1000 characters'; end if;
  if p_inventory_kind is null or p_inventory_kind not in ('equipment','consumable') then
    raise exception 'Choose equipment or consumables';
  end if;
  if p_quantity is null or p_quantity<0 or p_quantity>greatest(1000,p_original_quantity) then
    raise exception 'Enter a valid whole-number quantity';
  end if;

  select * into selected_shelf from public.shelves where id=p_shelf_id and status='active';
  if not found then raise exception 'Active shelf not found'; end if;
  perform public.inventory_require_action_access(selected_shelf.laboratory_id,'manage');
  perform 1 from public.shelves where id=p_shelf_id and status='active'
    and laboratory_id=selected_shelf.laboratory_id for update;
  if not found then raise exception 'The shelf changed. Reopen the item and try again'; end if;

  select * into selected_unit from public.inventory_units
    where id=p_unit_id and shelf_id=p_shelf_id and retired_at is null for update;
  if not found or selected_unit.details_version is distinct from p_edit_version then
    raise exception 'The item changed. Reopen it and try again';
  end if;
  perform 1 from public.inventory_units
    where shelf_id=p_shelf_id and retired_at is null and inventory_kind=selected_unit.inventory_kind
      and (id=p_unit_id or (selected_unit.inventory_kind='consumable'
        and lower(trim(item_name))=lower(trim(selected_unit.item_name))))
    order by id for update;
  select array_agg(id),sum(quantity) into stock_ids,current_quantity
    from public.inventory_units
    where shelf_id=p_shelf_id and retired_at is null and inventory_kind=selected_unit.inventory_kind
      and (id=p_unit_id or (selected_unit.inventory_kind='consumable'
        and lower(trim(item_name))=lower(trim(selected_unit.item_name))));
  if current_quantity is distinct from p_original_quantity::bigint then
    raise exception 'The quantity changed. Reopen the item and try again';
  end if;
  if exists(select 1 from public.inventory_units where id=any(stock_ids) and status='borrowed')
    or exists(select 1 from public.transactions where unit_id=any(stock_ids) and returned_at is null) then
    raise exception 'Return the borrowed item before editing its details';
  end if;

  if p_inventory_kind<>selected_unit.inventory_kind then
    if p_quantity not between 1 and 1000 then raise exception 'Enter a quantity from 1 to 1000 to change the category'; end if;
    if exists(select 1 from public.inventory_units where id=any(stock_ids)
        and (status<>'available' or condition<>'good')) then
      raise exception 'The category can only be changed for stock that is available and in good condition';
    end if;
    if exists(select 1 from public.inventory_units where shelf_id=p_shelf_id and retired_at is null
        and inventory_kind=p_inventory_kind and lower(trim(item_name))=lower(new_name)) then
      raise exception 'An item with that name already exists in the selected category on this shelf';
    end if;
    perform set_config('inventoscan.movement_notes','Inventory category changed',true);
    update public.inventory_units set retired_at=now(),
      quantity=case when inventory_kind='consumable' then 0 else quantity end
      where id=any(stock_ids);
    perform public.inventory_item_category_stock_move(p_shelf_id,'in',new_name,p_inventory_kind,
      p_quantity,'Inventory category changed',new_description);
    return;
  end if;

  if p_inventory_kind='equipment' and p_quantity<1 then
    raise exception 'Keep at least one equipment unit when editing';
  end if;
  if p_inventory_kind='consumable' and lower(new_name)<>lower(trim(selected_unit.item_name)) then
    if exists(select 1 from public.inventory_units where shelf_id=p_shelf_id and inventory_kind='consumable'
        and lower(trim(item_name))=lower(new_name) and consumable_number is distinct from selected_unit.consumable_number) then
      raise exception 'This shelf already uses that name for a different consumable reference';
    end if;
    -- Keep historical stock rows for the same QR under one name, so future receipts cannot reuse that QR for the old name.
    update public.inventory_units set item_name=new_name where shelf_id=p_shelf_id and inventory_kind='consumable'
      and retired_at is not null and consumable_number=selected_unit.consumable_number
      and lower(trim(item_name))=lower(trim(selected_unit.item_name));
  end if;
  update public.inventory_units set item_name=new_name,description=new_description,details_version=details_version+1
    where id=any(stock_ids);

  quantity_change := p_quantity-p_original_quantity;
  if quantity_change=0 then return; end if;
  if p_inventory_kind='consumable' then
    select id into usable_stock_id from public.inventory_units where id=any(stock_ids)
      and status='available' and condition='good' and quantity::bigint+quantity_change>=0;
    if usable_stock_id is not null then
      perform set_config('inventoscan.movement_notes','Quantity adjusted when editing item details',true);
      update public.inventory_units set quantity=quantity+quantity_change where id=usable_stock_id;
      return;
    end if;
    if quantity_change<0 then raise exception 'The new quantity would remove stock that is damaged or unavailable'; end if;
  end if;
  perform public.inventory_item_category_stock_move(p_shelf_id,'in',new_name,p_inventory_kind,
    quantity_change,'Quantity adjusted when editing item details',new_description);
end $$;

revoke all on function public.inventory_edit_shelf_item(uuid,uuid,integer,integer,text,text,integer,text) from public,anon;
grant execute on function public.inventory_edit_shelf_item(uuid,uuid,integer,integer,text,text,integer,text) to authenticated;
notify pgrst, 'reload schema';
commit;
