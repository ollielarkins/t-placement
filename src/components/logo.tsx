// The T-Placement mark: a sideways T (a bar with a line running right from its middle)
// that doubles as the T of the name, followed by "Placement".
export function Logo({ onDark = false }: { onDark?: boolean }) {
  return (
    <span role="img" aria-label="T-Placement" className="inline-flex items-center gap-1.5">
      <svg viewBox="0 0 28 28" width="26" height="26" aria-hidden="true" focusable="false">
        <rect x="3" y="3" width="6" height="22" rx="1.5" className="fill-teal" />
        <rect x="9" y="11" width="16" height="6" rx="1.5" className="fill-teal" />
      </svg>
      <span className={`text-xl font-bold tracking-tight ${onDark ? "text-white" : "text-navy"}`} aria-hidden="true">
        Placement
      </span>
    </span>
  );
}
