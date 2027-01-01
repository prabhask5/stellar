/**
 * Where the computer's layout begins: at 900 px. A phone held sideways has it too, whatever its
 * width: it is so low that a bar at the bottom would take a quarter of what there is to see. The
 * same is said in CSS by `md` (globals.css), and beside it wherever a style asks by itself.
 */
export const WIDE = "(min-width: 900px), (min-width: 768px) and (max-height: 480px)";
export const isWide = (): boolean => window.matchMedia(WIDE).matches;
