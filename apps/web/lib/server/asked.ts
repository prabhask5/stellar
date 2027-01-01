/** The first sign of a body, or "" when there is nothing in it. */
const firstOf = (body: ArrayBuffer): string => textOf(body.slice(0, 64)).trimStart().slice(0, 1);
const textOf = (body: ArrayBuffer): string => new TextDecoder().decode(body);

/** "Request Timeout", which neither PostgREST nor the auth server says. */
const NO_ANSWER = 408;

/** Whether an answer that says it is well, or that nothing is there, can be the database's or the auth server's. */
function isTheirs(url: string, init: RequestInit | undefined, status: number, body: ArrayBuffer) {
  const first = firstOf(body);
  // What is missing is said: `{"code":…,"message":…}`.
  if (status === 404) return first === "{";
  const { pathname } = new URL(url);
  // The auth server ends a session with a 204, and supabase-js takes any 2xx for it.
  if (pathname.endsWith("/auth/v1/logout")) return status === 204;
  // A session without its token is to supabase-js one that is over, and that would sign somebody out.
  if (pathname.endsWith("/auth/v1/token")) return textOf(body).includes('"access_token"');
  const method = (init?.method ?? "GET").toUpperCase();
  if (!pathname.includes("/rest/v1/") || method === "HEAD") return true;
  // A function that has nothing to say is a 204.
  if (pathname.includes("/rest/v1/rpc/")) return status === 204 || first !== "";
  const headers = new Headers(init?.headers);
  if (method === "GET" || headers.get("prefer")?.includes("return=representation"))
    return first === (headers.get("accept")?.includes("vnd.pgrst.object") ? "{" : "[");
  // So is a change or a deletion that asks for no rows.
  return status === 204 || method === "POST";
}

/**
 * `fetch` for the server's clients of Supabase. A gateway that is starting answers in its place, with a 404
 * and a list, or a 200 and nothing, and supabase-js makes that "no rows, and all is well": a token that was
 * stopped, a change that was saved, an export with nothing in it. Here it is a failure, as it should be. An
 * empty list of the database's own (200 and `[]`) stays one.
 */
export const asked: typeof fetch = async (input, init) => {
  const answer = await fetch(input, init);
  const { ok, status, statusText, headers } = answer;
  if (!ok && status !== 404) return answer;
  const body = await answer.arrayBuffer();
  const url = input instanceof Request ? input.url : String(input);
  if (!isTheirs(url, init, status, body)) {
    // (Told a 502 where a session is renewed, supabase-js goes on asking for half a minute.)
    const isToken = new URL(url).pathname.endsWith("/auth/v1/token");
    return Response.json(
      { message: "Supabase did not answer." },
      { status: isToken ? NO_ANSWER : 502 },
    );
  }
  // (A 204 may not even have an empty body.)
  return new Response(body.byteLength ? body : null, { status, statusText, headers });
};
