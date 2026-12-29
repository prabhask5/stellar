/** Which Stellar this is: the version in package.json, written in by the build (next.config.ts). */
export const APP_VERSION = process.env.STELLAR_VERSION ?? "";
/** Another text for every build, whether its number changed or not. */
export const APP_BUILD = process.env.STELLAR_BUILD ?? "";
export const API_VERSION = 1 as const;
