/**
 * The demo is the same app under `/demo`: `/demo/tasks` is `/tasks` on sample data. The address
 * alone says which of the two a page is. Everything a demo page loads is under `/demo` as well,
 * so an instance can be closed to the world and its demo left open with a single exception.
 */
export const DEMO = "/demo";
/** The page the demo is turned on at. */
export const DEMO_START = "/demo/start";

export const isDemoPath = (path: string): boolean => path === DEMO || path.startsWith(`${DEMO}/`);

/** `/demo/tasks` → `/tasks`: how the app itself knows its pages. */
export const plainPath = (path: string): string =>
  isDemoPath(path) ? path.slice(DEMO.length) || "/" : path;

/** `/tasks` → `/demo/tasks`. The home page is `/demo`, with whatever follows its slash. */
export const demoPath = (path: string): string =>
  DEMO + (path === "/" || /^\/[?#]/.test(path) ? path.slice(1) : path);
