import { useLayoutEffect, useRef } from 'react'
import './TableScroll.css'

export default function TableScroll({ label, className = '', visibleRows, children }) {
  const scrollRef = useRef(null)

  useLayoutEffect(() => {
    const viewport = scrollRef.current
    const table = viewport.querySelector('table')
    const rows = table?.tBodies[0]?.rows
    if (!visibleRows || !rows || rows.length <= visibleRows) {
      viewport.style.removeProperty('max-height')
      return
    }

    const lastVisibleRow = rows[visibleRows - 1]
    function fitRows() {
      const contentHeight = lastVisibleRow.getBoundingClientRect().bottom - table.getBoundingClientRect().top
      const frameHeight = viewport.offsetHeight - viewport.clientHeight
      viewport.style.maxHeight = `${contentHeight + frameHeight}px`
    }

    fitRows()
    const observer = new ResizeObserver(fitRows)
    observer.observe(table)
    if (table.tHead) observer.observe(table.tHead)
    for (const row of Array.from(rows).slice(0, visibleRows)) observer.observe(row)
    return () => observer.disconnect()
  }, [children, visibleRows])

  return <div ref={scrollRef} className={`table-scroll ${className}`.trim()} role="region" aria-label={label} tabIndex={0}>{children}</div>
}
