import { type ErrorCode } from "@stellar/shared";
import { type NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { getConfig, NotConfiguredError } from "./config";
import { DecryptError } from "./crypto";
import { explain, sentence } from "./explain";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  locked: 423,
  not_configured: 503,
  upstream_error: 502,
  internal_error: 500,
  needs_proof: 403,
  wrong_passcode: 403,
  wait: 429,
};

/** An error that maps onto the `{ error: { code, message } }` envelope. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterSeconds?: number;
  /** With `wait`: whether this passcode was looked at and was wrong. */
  readonly wrong?: boolean;
  constructor(code: ErrorCode, message: string, retryAfterSeconds?: number, wrong?: boolean) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.wrong = wrong;
  }
}

/** When there is nothing better to say, to those who are to come again (429, 503). */
const COME_AGAIN: Partial<Record<ErrorCode, number>> = { rate_limited: 30, not_configured: 30 };

export function errorResponse(
  code: ErrorCode,
  message: string,
  retryAfterSeconds = COME_AGAIN[code],
  wrong?: boolean,
): NextResponse {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (retryAfterSeconds) headers["Retry-After"] = String(retryAfterSeconds);
  return NextResponse.json(
    {
      error: {
        code,
        message: sentence(message),
        ...(retryAfterSeconds ? { retry_after_seconds: retryAfterSeconds } : {}),
        ...(wrong === undefined ? {} : { wrong }),
      },
    },
    { status: STATUS[code], headers },
  );
}

export function json<T>(
  data: T,
  init?: { status?: number; headers?: Record<string, string> },
): NextResponse {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: { "Cache-Control": "no-store", ...init?.headers },
  });
}

export function toErrorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError)
    return errorResponse(err.code, err.message, err.retryAfterSeconds, err.wrong);
  if (err instanceof ZodError) return errorResponse("bad_request", explain(err));
  if (err instanceof NotConfiguredError) return errorResponse("not_configured", err.message);
  if (err instanceof DecryptError) return errorResponse("internal_error", err.message);
  if (err instanceof SyntaxError)
    return errorResponse("bad_request", "The request body is not valid JSON.");
  console.error("[api] unexpected error", err);
  return errorResponse("internal_error", "Something went wrong on the server.");
}

/** Origins allowed to call the API from a browser context: the app itself and browser extensions. */
export function allowedOrigin(req: NextRequest): string | null {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  if (/^(chrome-extension|moz-extension|safari-web-extension):\/\//.test(origin)) return origin;
  const self = requestOrigin(req);
  if (origin === self) return origin;
  const publicUrl = getConfigSafe()?.publicAppUrl;
  if (publicUrl && origin === new URL(publicUrl).origin) return origin;
  return null;
}

function getConfigSafe() {
  try {
    return getConfig();
  } catch {
    return null;
  }
}

/** The app's public origin as the client sees it (honours reverse-proxy headers). */
export function requestOrigin(req: NextRequest): string {
  const configured = getConfigSafe()?.publicAppUrl;
  if (configured) return new URL(configured).origin;
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
    req.nextUrl.protocol.replace(":", "");
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    req.headers.get("host") ??
    req.nextUrl.host;
  return `${proto}://${host}`;
}

export function withCors(req: NextRequest, res: NextResponse): NextResponse {
  const origin = allowedOrigin(req);
  if (origin) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Access-Control-Allow-Credentials", "true");
    res.headers.append("Vary", "Origin");
  }
  return res;
}

export function preflight(req: NextRequest): NextResponse {
  const res = new NextResponse(null, { status: 204 });
  const origin = allowedOrigin(req);
  if (origin) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Access-Control-Allow-Credentials", "true");
    res.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Authorization,Content-Type");
    res.headers.set("Access-Control-Max-Age", "600");
    res.headers.append("Vary", "Origin");
  }
  return res;
}

/**
 * The Origin's host is the host the request was addressed to. A fallback for proxies that
 * do not pass the original scheme on: a wrong guess about http/https must not make the
 * app refuse its own pages (the passcode screen posts through here).
 */
function sameHost(req: NextRequest): boolean {
  try {
    const origin = new URL(req.headers.get("origin") ?? "").host;
    const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
      .split(",")[0]
      ?.trim();
    return origin !== "" && origin === host;
  } catch {
    return false;
  }
}

type Ctx<P> = { params: Promise<P> };
type Handler<P> = (req: NextRequest, params: P) => Promise<NextResponse> | NextResponse;

/** Wraps a route handler with the error envelope and CORS. */
export function api<P = Record<string, never>>(handler: Handler<P>) {
  return async (req: NextRequest, ctx: Ctx<P>): Promise<NextResponse> => {
    try {
      // Cross-site request forgery: a page on another site can make the browser send the
      // session cookie along with a POST. Browsers label such requests with their Origin, so
      // a cookie-authenticated write from an origin that is not this app is refused.
      // (Bearer-token clients carry no ambient credentials and are not affected.)
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        req.headers.has("origin") &&
        !req.headers.has("authorization") &&
        allowedOrigin(req) === null &&
        !sameHost(req)
      )
        throw new ApiError("forbidden", "This request came from another site.");
      const params = ctx?.params ? await ctx.params : ({} as P);
      return withCors(req, await handler(req, params));
    } catch (err) {
      return withCors(req, toErrorResponse(err));
    }
  };
}

/** The name in the address the caller used, without a port. */
export function hostOf(req: NextRequest): string {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0];
  const url = `http://${host?.trim()}`;
  return URL.canParse(url) ? new URL(url).hostname : "";
}

export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "unknown";
}

/** Largest JSON body an ordinary endpoint accepts (import passes its own, larger limit). */
export const MAX_BODY_BYTES = 1_000_000;

/**
 * The body as text, and no more of it than `largest` bytes, nor for longer than `ms`. What is still to come
 * then is not read: the caller has its answer, and nobody keeps taking in what it sends.
 */
async function textOf(req: NextRequest, largest: number, ms?: number): Promise<string> {
  // Refused before anything is read, where the length is said.
  if (Number(req.headers.get("content-length") ?? 0) > largest)
    throw new ApiError("bad_request", "The request is too large.");
  const reader = req.body?.getReader();
  if (!reader) return "";
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, refuse) => {
    if (ms)
      timer = setTimeout(
        () => refuse(new ApiError("bad_request", "The request was not sent whole.")),
        ms,
      );
  });
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), late]);
      if (done) return new TextDecoder().decode(Buffer.concat(parts));
      size += value.byteLength;
      if (size > largest) throw new ApiError("bad_request", "The request is too large.");
      parts.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function readJson(
  req: NextRequest,
  maxBytes = MAX_BODY_BYTES,
  ms?: number,
): Promise<unknown> {
  const text = await textOf(req, maxBytes, ms);
  return text ? JSON.parse(text, mended) : {};
}

/**
 * Half an emoji (a name that was cut by its length) and the character 0 are no text for a database:
 * it refuses the whole request, which would be sent again for ever. They are left out.
 */
const mended = (_key: string, value: unknown): unknown =>
  typeof value === "string" ? value.replace(/\p{Surrogate}|\0/gu, "") : value;

/** Secure cookies when the request arrived over HTTPS (directly or via a proxy). */
export function isSecure(req: NextRequest): boolean {
  return requestOrigin(req).startsWith("https://");
}
