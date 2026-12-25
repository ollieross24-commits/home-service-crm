/** The three gust lines of the Squall mark, blown up and running in from the left edge. Colours and motion are in globals.css. */
export function Gust({ className }: { className?: string }) {
  return (
    <svg viewBox="-34 2 68 32" className={className} fill="none" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
      <path className="gust-line" pathLength={1} d="M-160 13h182a4 4 0 1 0-4-4" />
      <path className="gust-line gust-line-2" pathLength={1} d="M-160 19h187a4 4 0 1 1-4 4" />
      <path className="gust-line gust-line-3" pathLength={1} d="M-160 25h168" />
    </svg>
  );
}
