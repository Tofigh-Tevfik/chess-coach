// Simple line icons, so the look does not depend on which symbols a Windows font contains.
const P = {
  today: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M9 15l2.2 2 3.8-4" />
    </>
  ),
  games: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 4h8v8H4zM12 12h8v8h-8z" fill="currentColor" stroke="none" />
    </>
  ),
  puzzles: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </>
  ),
  openings: (
    <path d="M12 7c-2.8-1.8-5.7-2-8.5-1.3v12.5c2.8-.7 5.7-.5 8.5 1.3 2.8-1.8 5.7-2 8.5-1.3V5.7C17.7 5 14.8 5.2 12 7zm0 0v12.5" />
  ),
  progress: <path d="M4 4v16h16M8 15.5l3.5-4 3 2.5L20 7.5" />,
  settings: (
    <>
      <path d="M4 7.5h9M18.5 7.5H20M4 16.5h1.5M11 16.5h9" />
      <circle cx="15.7" cy="7.5" r="2.5" />
      <circle cx="8.2" cy="16.5" r="2.5" />
    </>
  ),
  review: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L20.5 20.5" />
    </>
  ),
  play: (
    <>
      <circle cx="12" cy="7" r="3.3" />
      <path d="M8.5 11h7M10.5 11c0 3.5-1 5.5-3 8.5h9c-2-3-3-5-3-8.5" />
    </>
  ),
  first: <path d="M7 6v12M18 6l-8 6 8 6z" />,
  prev: <path d="M15.5 6l-7 6 7 6" />,
  next: <path d="M8.5 6l7 6-7 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};
P.opening = P.openings;
export const Icon = ({ n, size = 20 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {P[n]}
  </svg>
);
