// Three circles that meet: the three applications in one.
export function Logo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <g fill="currentColor" fillOpacity="0.55">
        <circle cx="20" cy="14" r="11" />
        <circle cx="14" cy="25" r="11" />
        <circle cx="26" cy="25" r="11" />
      </g>
    </svg>
  );
}
