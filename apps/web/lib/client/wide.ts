/**
 * Where the computer's layout begins: at 900 px, and for a low window of a computer earlier: a bar at the bottom would
 * take a quarter of what there is to see. The same is said in CSS by `md` (globals.css), and beside it wherever a style
 * asks by itself. A phone on its side has it in CSS alone, unseen: it asks to be turned, and what is under that is not
 * to be made anew.
 */
export const WIDE =
  "(min-width: 900px) and (min-height: 501px), (min-width: 900px) and (pointer: fine), (min-width: 768px) and (max-height: 480px) and (pointer: fine)";
export const isWide = (): boolean => window.matchMedia(WIDE).matches;
