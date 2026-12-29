/** Cookie names, kept free of imports so the proxy bundle stays small. */
export const AUTH_COOKIE = "sp-auth";
export const DEVICE_COOKIE = "sp-device";
/**
 * This device has the planner on it. Its pages are for it even when its session has ended: what is
 * on it can still be read. Signing out takes it away; the page can do that with no signal, too.
 */
export const HERE_COOKIE = "sp-here";
