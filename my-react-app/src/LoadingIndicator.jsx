import { createPortal } from 'react-dom'
import './LoadingIndicator.css'

export default function LoadingIndicator({ label }) {
  return createPortal(
    <div className="loading-indicator" role="status">
      <span className="loading-indicator-spinner" aria-hidden="true" />
      <span className="loading-indicator-label">{label}</span>
    </div>,
    document.body
  )
}
