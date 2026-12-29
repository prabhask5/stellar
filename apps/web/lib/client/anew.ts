/**
 * The app begins again, with nothing of this page: loaded anew, here or at another address. In the
 * demo there is no server that it could come from another way, so its journeys take this over, and
 * the page stays while the app in it is made again (components/demo/player.ts).
 */
let taken: ((path?: string) => void) | undefined;
export const takeAnew = (by: typeof taken): void => void (taken = by);

export function beginAnew(path?: string): void {
  if (taken) taken(path);
  else if (path === undefined) window.location.reload();
  else window.location.assign(path);
}
