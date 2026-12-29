"use client";

import type { Instance } from "@stellar/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/client/api";
import { APP_VERSION } from "@/lib/version";
import { Fact, Facts, Row, Rows, Say } from "./parts";

const SOURCE = "https://github.com/prabhask5/stellar";

/** What this is, and which version of it. */
export function About() {
  const { data } = useQuery({
    queryKey: ["instance"],
    queryFn: () => api<Instance>("/api/v1/instance"),
    staleTime: 60_000,
  });
  return (
    <>
      <Say>A planner over a living galaxy, on your own server.</Say>
      <div className="glass mb-3.5 rounded-list px-4 py-0.5">
        <Facts>
          <Fact name="Version">{APP_VERSION}</Fact>
          {/* An app that is open stays the one it was, when the server has a new one. */}
          {data && data.version !== APP_VERSION && (
            <Fact name="On your server">{data.version}</Fact>
          )}
        </Facts>
      </div>
      <Rows>
        <Row
          name="The API"
          about="What a program can ask of Stellar, described for programs"
          href="/api/v1/openapi.json"
        />
        <Row name="The source" about={SOURCE.replace("https://", "")} href={SOURCE} />
      </Rows>
    </>
  );
}
