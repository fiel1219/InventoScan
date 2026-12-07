/*
 * From Uiverse.io by Danishrehman786 - https://uiverse.io/Danishrehman786/kind-grasshopper-43
 * MIT License, Copyright (c) Danishrehman786 (Danish Rehman)
 */
import './LoadingIndicator.css'

// Negative entries identify downward-pointing triangles. Values are milliseconds.
const rows = [
  [900, -850, 800, -750, 700],
  [50, -100, 1000, -830, 670, -650, 600],
  [-150, 200, -170, 330, -500, 550, -500],
  [-250, 300, -350, 400, -450],
]

export default function LoadingIndicator({ label, fullscreen = false }) {
  return (
    <div className={fullscreen ? 'loading-indicator loading-indicator-fullscreen' : 'loading-indicator'} role="status">
      <div className="loading-indicator-grid" aria-hidden="true">
        {rows.map((row, rowIndex) => (
          <div className="loading-indicator-row" key={rowIndex}>
            {row.map((delay, columnIndex) => (
              <span key={columnIndex} className="loading-indicator-tip"
                style={{ animationDelay: `-${Math.abs(delay)}ms`, transform: delay < 0 ? 'rotate(180deg)' : undefined }} />
            ))}
          </div>
        ))}
      </div>
      <span className="loading-indicator-label">{label}</span>
    </div>
  )
}
