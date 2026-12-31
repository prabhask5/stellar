/**
 * It is under way: a moon goes round a star, as in the app's own icon. It stands in the middle of
 * the control that was pressed, in place of its words, and nothing changes its size for it. What is
 * over in a blink never shows it (eclipse.css: `.sp-waits`).
 *
 * All that moves is inside the drawing. As elements of the page they would each get a layer, and an
 * iPhone then stops showing the card around them for as long as they move.
 */
export function Orbiting() {
  return (
    <i className="sp-orbiting" aria-hidden="true">
      <svg viewBox="-20 -14 40 28" width="40" height="28" fill="none">
        <g className="sp-orbit-in">
          <g transform="rotate(-20)">
            <ellipse rx="12" ry="5" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
            <path
              d="M0-5.6C.7-1.7 1.7-.7 5.6 0 1.7.7.7 1.7 0 5.6-.7 1.7-1.7.7-5.6 0-1.7-.7-.7-1.7 0-5.6Z"
              fill="currentColor"
            />
            <g className="sp-orbit-x">
              <circle className="sp-orbit-y" r="2.5" fill="currentColor" />
            </g>
          </g>
        </g>
      </svg>
    </i>
  );
}
