import { type CSSProperties, useId } from "react";

/** The small drawings that stand for amounts: orbits, arcs, planets and the edge of a large one. */

const gold = "var(--sp-accent)";

/** One dot per thing on an orbit; the ones that are done are lit. */
export function Orbit({ total, done, size = 30 }: { total: number; done: number; size?: number }) {
  const n = Math.min(total, 9);
  const lit = total > 9 ? Math.round((done / total) * 9) : done;
  return (
    <svg width={size} height={size} viewBox="-15 -15 30 30" aria-hidden="true">
      <circle r="11" fill="none" stroke="rgba(255,255,255,.13)" strokeWidth="1.2" />
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 6.283 - 1.57;
        return (
          <circle
            key={i}
            cx={(11 * Math.cos(a)).toFixed(1)}
            cy={(11 * Math.sin(a)).toFixed(1)}
            r={i < lit ? 3 : 2.2}
            fill={i < lit ? gold : "#5b5490"}
          />
        );
      })}
    </svg>
  );
}

/** A share of a circle. `moon` puts a small one on its orbit. */
export function Arc({ value, color, moon }: { value: number; color: string; moon?: boolean }) {
  return (
    <svg width="30" height="30" viewBox="-15 -15 30 30" aria-hidden="true">
      <circle r="11" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3" />
      {value > 0 && (
        <circle
          r="11"
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${Math.min(1, value) * 100} 100`}
          transform="rotate(-90)"
        />
      )}
      {moon && <circle cx="-9.5" cy="-5.5" r="3" fill="#efeaff" />}
    </svg>
  );
}

/** A planet's edge in the corner of a card. */
export function Limb({ size, right, top }: { size: number; right: number; top: number }) {
  return (
    <span className="sp-limb" aria-hidden="true">
      <i style={{ "--d": `${size}px`, "--r": `${right}px`, "--t": `${top}px` } as CSSProperties} />
    </span>
  );
}

/** Light side, body, dark side, and the colour of its bar. */
export const HUES = [
  ["#fff0cf", "#f2c98a", "#b98352", "var(--sp-accent)"],
  ["#ece6ff", "#b3a4f2", "#6a58b8", "var(--sp-lilac)"],
  ["#ffe4ec", "#efaac2", "#a8607f", "var(--sp-rose)"],
  ["#e2f2ff", "#9cc8f5", "#4f79b8", "var(--sp-azure)"],
] as const;
export const WASHES = ["wash-gold", "wash-lilac", "wash-rose", "wash-blue"] as const;

/** A list of goals as a planet: it grows with what is reached, and every goal reached is a moon. */
export function Planet({
  value,
  hue,
  moons = 0,
  size = 64,
}: {
  value: number;
  hue: number;
  moons?: number;
  size?: number;
}) {
  const id = useId();
  const [light, body, dark] = HUES[hue % HUES.length]!;
  const r = 9 + Math.min(1, value) * 9;
  const ringed = hue % HUES.length === 1;
  const lit = `url(#${id})`;
  return (
    <span
      className="sp-planet"
      data-bone="0.55"
      style={{ width: size, height: size, "--u": `${size / 64}px` } as CSSProperties}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 64 64">
        <defs>
          <radialGradient id={id} cx=".34" cy=".26" r=".9">
            <stop offset="0" stopColor={light} />
            <stop offset=".45" stopColor={body} />
            <stop offset=".86" stopColor={dark} />
            <stop offset="1" stopColor="#1d1846" />
          </radialGradient>
          <clipPath id={`${id}c`}>
            <circle cx="32" cy="32" r={r} />
          </clipPath>
        </defs>
        {ringed && (
          <ellipse
            cx="32"
            cy="32"
            rx={r * 1.75}
            ry={r * 0.46}
            fill="none"
            stroke={body}
            strokeOpacity=".5"
            strokeWidth="2.6"
            transform="rotate(-18 32 32)"
          />
        )}
        <circle cx="32" cy="32" r={r} fill={lit} />
        <g clipPath={`url(#${id}c)`} fill="none" stroke="#fff" strokeOpacity=".16">
          <path d={`M8 ${30 - r * 0.3}q24 5 48 -4`} strokeWidth={r * 0.2} />
          <path d={`M8 ${34 + r * 0.32}q24 6 48 -3`} strokeWidth={r * 0.13} />
        </g>
        {ringed && (
          <path
            d={`M${32 - r * 1.75} 32a${r * 1.75} ${r * 0.46} 0 0 0 ${r * 3.5} 0`}
            fill="none"
            stroke={light}
            strokeOpacity=".85"
            strokeWidth="2.6"
            transform="rotate(-18 32 32)"
          />
        )}
      </svg>
      {/* Elements, not shapes in the picture: those are drawn again in every frame they turn. */}
      {Array.from({ length: Math.min(moons, 6) }, (_, i) => (
        <i
          key={i}
          className="sp-moon"
          style={{ "--sp": `${9 + i * 5}s`, "--far": r + 6 + i * 3, color: light } as CSSProperties}
        />
      ))}
    </span>
  );
}
