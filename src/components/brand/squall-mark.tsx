/** Squall's mark: three gust lines curling at the end, like wind on a squall line. */
export function SquallMark({
  size = 36,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      className={className}
      aria-hidden
    >
      <rect width="36" height="36" rx="9" fill="var(--primary)" />
      <g
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="2.6"
        strokeLinecap="round"
      >
        <path d="M7 13h15a4 4 0 1 0-4-4" />
        <path d="M7 19h20a4 4 0 1 1-4 4" />
        <path d="M7 25h8" />
      </g>
    </svg>
  );
}
