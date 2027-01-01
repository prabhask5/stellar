import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildOpenApi, OPERATIONS } from "@stellar/shared/openapi";
import { fromRoot } from "../../support/paths.ts";

const API = fromRoot("apps/web/app/api");
/** Where an operation is, from `/api` on. */
const whole = (op: { base?: string; path: string }) => `${op.base ? "" : "/v1"}${op.path}`;
const METHODS = ["get", "post", "put", "patch", "delete"] as const;

function routeFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) routeFiles(full, out);
    else if (name === "route.ts") out.push(full);
  }
  return out;
}

describe("OpenAPI document", () => {
  it("is a valid OpenAPI 3.1 document", () => {
    const doc = buildOpenApi("9.9.9") as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, Record<string, { operationId?: string; responses?: object }>>;
    };
    // What the app serves is this object as JSON, so it must survive serialisation unchanged.
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
    expect(doc.openapi).toMatch(/^3\.1\.\d+$/);
    expect(doc.info.title).toBeTruthy();
    expect(doc.info.version).toBe("9.9.9");
    expect(Object.keys(doc.paths).length).toBeGreaterThan(0);
    for (const [path, item] of Object.entries(doc.paths)) {
      expect(path, path).toMatch(/^\//);
      for (const [method, op] of Object.entries(item)) {
        if (method === "servers") continue;
        const where = `${method} ${path}`;
        expect(METHODS as readonly string[], where).toContain(method);
        expect(op.operationId, where).toBeTruthy();
        expect(Object.keys(op.responses ?? {}).length, where).toBeGreaterThan(0);
        // Every path parameter in the address is declared.
        const declared = ((op as { parameters?: { name: string; in: string }[] }).parameters ?? [])
          .filter((p) => p.in === "path")
          .map((p) => p.name);
        for (const [, name] of path.matchAll(/\{(\w+)\}/g)) expect(declared, where).toContain(name);
      }
    }
  });

  it("describes every documented operation with a real route handler", () => {
    for (const op of OPERATIONS) {
      const file = resolve(API, `.${whole(op).replace(/\{(\w+)\}/g, "[$1]")}`, "route.ts");
      expect(existsSync(file), `${op.method} ${op.path}`).toBe(true);
      expect(readFileSync(file, "utf8"), `${op.method} ${op.path}`).toMatch(
        new RegExp(`export (const|function|async function) ${op.method.toUpperCase()}\\b`),
      );
    }
  });

  it("covers every route under apps/web/app/api", () => {
    const documented = new Set(OPERATIONS.map(whole));
    // Routes are discovered from the filesystem, so a new one is checked without editing this test.
    const files = routeFiles(API);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const path = file.slice(API.length, -"/route.ts".length).replace(/\[([\w.]+)\]/g, "{$1}");
      if (path === "/{...path}") continue; // says that there is nothing
      expect(documented.has(path), path).toBe(true);
      // Every method the handler exports is described, not just the path.
      const source = readFileSync(file, "utf8");
      for (const method of METHODS)
        if (
          new RegExp(`export (const|function|async function) ${method.toUpperCase()}\\b`).test(
            source,
          )
        )
          expect(
            OPERATIONS.some((o) => whole(o) === path && o.method === method),
            `${method} ${path}`,
          ).toBe(true);
    }
  });

  it("resolves every $ref and gives each operation a unique id", () => {
    const doc = buildOpenApi() as {
      components: { schemas: Record<string, unknown> };
      paths: Record<string, Record<string, { operationId: string }>>;
    };
    const refs = [...JSON.stringify(doc.paths).matchAll(/#\/components\/schemas\/(\w+)/g)].map(
      (m) => m[1] as string,
    );
    for (const name of refs) expect(doc.components.schemas[name], name).toBeDefined();
    const ids = Object.values(doc.paths).flatMap((p) =>
      Object.values(p).flatMap((o) => o.operationId ?? []),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("says that a timer that has moved on comes back with the refusal", () => {
    const doc = buildOpenApi() as unknown as {
      paths: Record<string, { post: { responses: Record<string, unknown> } }>;
    };
    expect(JSON.stringify(doc.paths["/focus/actions"]!.post.responses["409"])).toContain(
      "#/components/schemas/FocusActionResponse",
    );
  });

  it("says of what a token does with the passcode how it is sent, and what is answered", () => {
    type Described = {
      "x-proof"?: string;
      requestBody?: unknown;
      responses: Record<string, { description: string }>;
    };
    const doc = buildOpenApi() as unknown as {
      paths: Record<string, Record<string, Described>>;
      components: { schemas: Record<string, { required?: string[] }> };
    };
    const proven = OPERATIONS.filter((op) => op.proof);
    expect(proven.length).toBeGreaterThan(8);
    for (const op of proven) {
      const said = doc.paths[op.path]![op.method]!;
      const what = `${op.method} ${op.path}`;
      expect(said["x-proof"], what).toBe("passcode");
      expect(JSON.stringify(said.requestBody), what).toContain("#/components/schemas/Proof");
      for (const status of ["400", "401", "403", "429"])
        expect(said.responses[status], `${what} ${status}`).toBeDefined();
      expect(said.responses["403"]!.description, what).toContain("needs_proof");
    }
    expect(doc.components.schemas.PasscodeChange!.required).toEqual(["new_passcode"]);
  });
});
