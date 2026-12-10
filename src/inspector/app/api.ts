import type { InspectorPlan, InspectorStatus } from "../types.ts";

interface Bootstrap {
  defaultQuery: string;
}

export interface RunResult {
  status: number;
  ms: number;
  bytes: number;
  body: unknown;
}

class ApiError extends Error {}

export function readBootstrap(): Bootstrap {
  const element = document.getElementById("backeneko-bootstrap");
  try {
    const parsed = JSON.parse(element?.textContent ?? "{}") as { defaultQuery?: unknown };
    return {
      defaultQuery:
        typeof parsed.defaultQuery === "string" && parsed.defaultQuery.trim()
          ? parsed.defaultQuery
          : "{ __typename }",
    };
  } catch {
    return { defaultQuery: "{ __typename }" };
  }
}

export function fetchStatus(): Promise<InspectorStatus> {
  return getJson<InspectorStatus>("/__backeneko/status");
}

export function fetchIntrospection(): Promise<unknown> {
  return getJson<unknown>("/__backeneko/introspection");
}

interface PlanRequest {
  query: string;
  operationName?: string | null;
}

export async function fetchPlan(body: PlanRequest): Promise<InspectorPlan> {
  return postJson<InspectorPlan>("/__backeneko/plan", body);
}

export async function formatQuery(query: string): Promise<string> {
  const result = await postJson<{ query?: string; error?: string }>("/__backeneko/format", { query });
  if (typeof result.query !== "string") throw new ApiError(result.error ?? "could not format the query");
  return result.query;
}

interface InspectorReloadEvent {
  seq: number;
  kind: "schema" | "modules" | "reconnect";
}

export function subscribeInspectorEvents(
  onReload: (event: InspectorReloadEvent) => void,
): EventSource {
  const source = new EventSource("/__backeneko/events");
  let opened = false;

  source.addEventListener("open", () => {
    if (opened) onReload({ seq: 0, kind: "reconnect" });
    opened = true;
  });

  source.addEventListener("reload", (event) => {
    let seq = 0;
    let kind: InspectorReloadEvent["kind"] = "modules";
    try {
      const data = JSON.parse((event as MessageEvent).data) as {
        seq?: unknown;
        kind?: unknown;
      };
      if (typeof data.seq === "number") seq = data.seq;
      if (data.kind === "schema") kind = "schema";
    } catch {
      // A malformed frame still means something reloaded.
    }
    onReload({ seq, kind });
  });

  return source;
}

export async function runQuery(
  query: string,
  variables: unknown,
  headers: Record<string, string>,
  operationName: string | null,
): Promise<RunResult> {
  const started = performance.now();
  const response = await fetch("/graphql", {
    method: "POST",
    headers: {
      accept: "application/graphql-response+json, application/json",
      ...headers,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      query,
      variables: variables ?? undefined,
      operationName: operationName ?? undefined,
    }),
  });
  const text = await response.text();
  const ms = Math.round(performance.now() - started);
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Keep the raw text; the response pane shows it as is.
  }
  return {
    status: response.status,
    ms,
    bytes: new TextEncoder().encode(text).byteLength,
    body,
  };
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { accept: "application/json" } });
  return readResponse<T>(response);
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return readResponse<T>(response);
}

async function readResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(`${response.status} ${response.statusText}: ${text.slice(0, 200)}`);
  }
  if (!response.ok) {
    throw new ApiError(errorMessage(parsed) ?? `HTTP ${response.status}`);
  }
  return parsed as T;
}

function errorMessage(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { error?: unknown; errors?: unknown };
  if (typeof record.error === "string") return record.error;
  if (Array.isArray(record.errors)) {
    const first = record.errors[0] as { message?: unknown } | undefined;
    if (first && typeof first.message === "string") return first.message;
  }
  return null;
}
