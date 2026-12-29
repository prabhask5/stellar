import { ApiError, api, preflight } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Whatever is no route of the API says so in the API's own words, and not with a page. */
const nothing = api(() => {
  throw new ApiError("not_found", "There is nothing at this address.");
});
export { nothing as DELETE, nothing as GET, nothing as PATCH, nothing as POST, nothing as PUT };
