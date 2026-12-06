const icons = {
  dashboard: <>
    <rect x="3" y="3" width="8" height="11" rx="1.5" />
    <rect x="15" y="3" width="6" height="5" rx="1.5" />
    <rect x="15" y="12" width="6" height="9" rx="1.5" />
    <rect x="3" y="18" width="8" height="3" rx="1" />
  </>,
  shelves: <path d="M3 3v18m18-18v18M3 10h18M3 19h18M6 10V5h5v5m3 0V7h4v3M6 19v-5h7v5m3 0v-4h2v4" />,
  inventory: <path d="M4 6.5 12 3l8 3.5v11L12 21l-8-3.5zM4 6.5l8 3.5 8-3.5M12 10v11m-4-16.3 8 3.5v4" />,
  checks: <path d="M9 5H6a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 14l2.5 2.5L16 11" />,
  scan: <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 7h3v3H7zm7 0h3v3h-3zm-7 7h3v3H7zm7 0h3v3h-1" />,
  returns: <path d="m8 9-4 4 4 4m-4-4h11a4 4 0 0 0 0-8h-3m-2 15h8a2 2 0 0 0 2-2v-3" />,
  history: <path d="M3 11a9 9 0 1 1 2.2 7.2M3 5v6h6m3-4v5l3 2" />,
  reports: <path d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm8 0v5h4m-9 9v-3m3 3v-6m3 6v-4" />,
  users: <>
    <circle cx="9" cy="8" r="3" />
    <path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-14.8a3 3 0 0 1 0 5.7M21 20v-2a4 4 0 0 0-3-3.9" />
  </>,
  approvals: <path d="M12 3c2.6 1.8 5.3 2.4 8 3v5a10 10 0 0 1-8 10 10 10 0 0 1-8-10V6c2.7-.6 5.4-1.2 8-3Zm-4 9 2.5 2.5L16 9" />,
  laboratory: <path d="M4 21h16M6 21V8h12v13M4 8l8-5 8 5M9 12h2m2 0h2m-6 4h2m2 0h2" />,
  logout: <path d="M10 5H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h5m5-12 5 5-5 5m-7-5h12" />,
  equipment: <>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M12 16v4m-4 0h8M3 13h18" />
  </>,
  consumables: <path d="M4 8h7v12H4zM13 5h7v15h-7zM4 8l1.5-3h4L11 8m2-3 1.5-2h4L20 5M6 12h3m6-3h3m-3 3h3" />,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="m11 6-6 6 6 6M5 12h14" />,
}

export default function AppIcon({ name }) {
  return <svg className="app-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {icons[name]}
  </svg>
}
