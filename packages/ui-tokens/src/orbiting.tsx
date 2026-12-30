/**
 * It is under way: a moon goes round a star, as in the app's own icon. It stands in the middle of
 * the control that was pressed, in place of its words, and nothing changes its size for it. What is
 * over in a blink never shows it (eclipse.css: `.sp-waits`).
 */
export function Orbiting() {
  return (
    <i className="sp-orbiting" aria-hidden="true">
      <i>
        <svg viewBox="-15 -9 30 18" width="30" height="18" fill="none">
          <ellipse rx="12" ry="5" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
          <path
            d="M0-5.6C.7-1.7 1.7-.7 5.6 0 1.7.7.7 1.7 0 5.6-.7 1.7-1.7.7-5.6 0-1.7-.7-.7-1.7 0-5.6Z"
            fill="currentColor"
          />
        </svg>
        <b>
          <u />
        </b>
      </i>
    </i>
  );
}
