/** The planner's own mark: a small sun, its orbit, and the planet on it. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
      <ellipse
        rx="10.5"
        ry="4.2"
        fill="none"
        stroke="var(--sp-lilac)"
        strokeOpacity=".75"
        strokeWidth="1.5"
        transform="rotate(-22)"
      />
      <circle r="4" fill="var(--sp-accent)" />
      <circle cx="9.2" cy="-5.2" r="1.7" fill="var(--sp-champagne)" />
    </svg>
  );
}
