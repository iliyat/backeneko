import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse } from "graphql";
import { buildExecutableSchema } from "../../src/schema/resolvers.ts";
import { runtime } from "../../src/runtime.ts";
import { startServer, type ServerHandle } from "../../src/request/server.ts";
import { isIntrospectionOnly } from "../../src/request/split.ts";
import { notifyInspectorReload } from "../../src/inspector/events.ts";
import { starterQuery } from "../../src/inspector/default-query.ts";
import { mockModules } from "../helpers.ts";

const SDL = `
type User {
  id: ID!
}

type Query {
  hello: String!
  other: String!
  user(id: ID!): User
}

type Mutation {
  ping: String!
}
`;

let dir = "";
let server: ServerHandle;

beforeEach(async () => {
  runtime.schema = buildExecutableSchema(SDL);
  runtime.modules = mockModules({});
  runtime.interceptors = [];
  dir = await mkdtemp(path.join(os.tmpdir(), "backeneko-inspector-"));
  server = startServer(0, { workspace: { dir, source: null } });
});

afterEach(async () => {
  server.stop();
  await rm(dir, { recursive: true, force: true });
  runtime.schema = null;
  runtime.modules = mockModules({});
  runtime.interceptors = [];
});

function url(pathname: string): string {
  return `http://localhost:${server.port}${pathname}`;
}

async function post(pathname: string, body: unknown): Promise<Response> {
  return postTo(server.port, pathname, body);
}

async function postTo(port: number, pathname: string, body: unknown): Promise<Response> {
  return fetch(`http://localhost:${port}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function startProxied(): ServerHandle {
  return startServer(0, {
    proxy: { target: "http://127.0.0.1:1", timeoutMs: 200 },
    workspace: { dir, source: null },
  });
}

describe("web inspector", () => {
  test("serves the inspector shell with a starter query", async () => {
    const response = await fetch(url("/"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");

    const html = await response.text();
    expect(html).toContain('id="app"');
    expect(html).toContain("/__backeneko/inspector.js");
    expect(html).toContain("/__backeneko/inspector.css");
    expect(html).toContain("hello");
  });

  test("serves the browser bundle and stylesheet", async () => {
    const js = await fetch(url("/__backeneko/inspector.js"));
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("text/javascript");
    expect(js.headers.get("cache-control")).toContain("immutable");
    expect((await js.text()).length).toBeGreaterThan(10_000);

    const css = await fetch(url("/__backeneko/inspector.css"));
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    expect((await css.text()).length).toBeGreaterThan(100);
  });

  test("returns introspection from the merged schema", async () => {
    const response = await fetch(url("/__backeneko/introspection"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      __schema?: { queryType?: { name?: string } };
    };
    expect(body.__schema?.queryType?.name).toBe("Query");
  });

  test("reports overrides, interceptors and generated files", async () => {
    const entry = path.join(dir, "intercept", "queries", "hello.ts");
    runtime.interceptors = [
      {
        file: entry,
        scope: "query",
        name: "hello",
        before: (payload) => payload,
      },
    ];
    runtime.modules = mockModules({ overridden: { Query: ["hello"] } });

    await mkdir(path.join(dir, "override", "queries"), { recursive: true });
    await writeFile(path.join(dir, "override", "queries", "hello.ts"), "export default () => 'x';\n");
    await mkdir(path.join(dir, "override", "entities"), { recursive: true });
    await writeFile(path.join(dir, "override", "entities", "User.ts"), "export default {};\n");
    await writeFile(path.join(dir, "override", "entities", "Gone.ts"), "export default {};\n");
    await mkdir(path.join(dir, "generated", "entities"), { recursive: true });
    await writeFile(path.join(dir, "generated", "entities", "User.ts"), "export default {};\n");

    const response = await fetch(url("/__backeneko/status"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      roots: Array<{ typeName: string; fields: Array<{ name: string; override: boolean; overrideFile: string | null }> }>;
      overrides: { roots: Array<{ file: string; stale: boolean }>; entities: Array<{ name: string; stale: boolean }> };
      interceptors: Array<{ name: string; hooks: string[]; file: string }>;
      generated: { entities: number };
    };

    const query = body.roots.find((root) => root.typeName === "Query");
    const hello = query?.fields.find((field) => field.name === "hello");
    expect(hello?.override).toBe(true);
    expect(hello?.overrideFile?.endsWith("override/queries/hello.ts")).toBe(true);

    expect(body.overrides.roots).toHaveLength(1);
    expect(body.overrides.roots[0]?.stale).toBe(false);
    expect(body.overrides.entities.find((entity) => entity.name === "Gone")?.stale).toBe(true);
    expect(body.interceptors[0]?.name).toBe("hello");
    expect(body.interceptors[0]?.hooks).toEqual(["before"]);
    expect(body.interceptors[0]?.file.endsWith("intercept/queries/hello.ts")).toBe(true);
    expect(body.generated.entities).toBe(1);
  });
});

describe("route planner", () => {
  test("splits overridden and forwarded root fields", async () => {
    runtime.modules = mockModules({ overridden: { Query: ["hello"] } });
    const proxied = startProxied();
    try {
      const response = await postTo(proxied.port, "/__backeneko/plan", {
        query: "query Q { hello other }",
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        mode: string;
        rootTypeName: string;
        localFields: string[];
        remoteFields: string[];
        operations: Array<{ name: string; type: string }>;
      };
      expect(body.mode).toBe("split");
      expect(body.rootTypeName).toBe("Query");
      expect(body.localFields).toEqual(["hello"]);
      expect(body.remoteFields).toEqual(["other"]);
      expect(body.operations).toEqual([{ name: "Q", type: "query" }]);
    } finally {
      proxied.stop();
    }
  });

  test("routes an operation with an override locally and everything else remotely", async () => {
    runtime.modules = mockModules({ overridden: { Query: ["hello"] } });
    const proxied = startProxied();
    try {
      const local = (await (
        await postTo(proxied.port, "/__backeneko/plan", { query: "{ hello }" })
      ).json()) as { mode: string };
      expect(local.mode).toBe("local");

      const proxy = (await (
        await postTo(proxied.port, "/__backeneko/plan", { query: "{ other }" })
      ).json()) as { mode: string };
      expect(proxy.mode).toBe("proxy");
    } finally {
      proxied.stop();
    }
  });

  test("reports a local route when no proxy is configured", async () => {
    const body = (await (await post("/__backeneko/plan", { query: "{ other }" })).json()) as {
      mode: string;
      localFields: string[];
      remoteFields: string[];
    };
    expect(body.mode).toBe("local");
    expect(body.localFields).toEqual(["other"]);
    expect(body.remoteFields).toEqual([]);
  });

  test("an operation interceptor mode forces the whole route", async () => {
    runtime.interceptors = [
      {
        file: path.join(dir, "intercept", "operations", "default.ts"),
        scope: "operation",
        name: "default",
        mode: "proxy",
        before: (payload) => payload,
      },
    ];
    const proxied = startProxied();
    try {
      const body = (await (
        await postTo(proxied.port, "/__backeneko/plan", { query: "{ hello }" })
      ).json()) as {
        mode: string;
        operationMode: string;
        interceptors: Array<{ name: string; candidate: boolean }>;
      };
      expect(body.mode).toBe("proxy");
      expect(body.operationMode).toBe("proxy");
      expect(body.interceptors[0]?.candidate).toBe(true);
    } finally {
      proxied.stop();
    }
  });

  test("asks for an operation name when the document has several", async () => {
    const body = (await (
      await post("/__backeneko/plan", { query: "query A { hello }\nquery B { other }" })
    ).json()) as { mode: string; error: string | null; operations: Array<{ name: string }> };
    expect(body.mode).toBe("error");
    expect(body.error).toContain("Must provide operation name");
    expect(body.operations.map((operation) => operation.name)).toEqual(["A", "B"]);
  });

  test("reports parse and validation errors", async () => {
    const parseError = (await (await post("/__backeneko/plan", { query: "{ hello" })).json()) as {
      mode: string;
      error: string | null;
    };
    expect(parseError.mode).toBe("error");
    expect(parseError.error).toContain("Syntax Error");

    const validation = (await (await post("/__backeneko/plan", { query: "{ nope }" })).json()) as {
      errors: Array<{ message: string }>;
    };
    expect(validation.errors[0]?.message).toContain("Cannot query field");
  });

  test("formats a query through the endpoint", async () => {
    const response = await post("/__backeneko/format", { query: "{ hello other }" });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { query: string };
    expect(body.query).toContain("hello");
    expect(body.query).toContain("\n");
  });

  test("returns 404 for an unknown inspector endpoint", async () => {
    const response = await fetch(url("/__backeneko/nope"));
    expect(response.status).toBe(404);
  });

  test("streams reload events over SSE", async () => {
    const controller = new AbortController();
    const response = await fetch(url("/__backeneko/events"), {
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();
    const decoder = new TextDecoder();
    let buffer = "";

    const readUntil = async (needle: string): Promise<void> => {
      const deadline = Date.now() + 2_000;
      while (!buffer.includes(needle)) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${needle}`);
        const chunk = await reader!.read();
        if (chunk.done) throw new Error("SSE stream ended unexpectedly");
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    };

    try {
      await readUntil("event: ready");
      notifyInspectorReload("modules");
      await readUntil("event: reload");
      expect(buffer).toContain('"kind":"modules"');
    } finally {
      controller.abort();
      await reader?.cancel().catch(() => {});
    }
  });
});

describe("introspection through the proxy server", () => {
  test("answers introspection locally when the upstream is unavailable", async () => {
    const proxied = startServer(0, {
      proxy: { target: "http://127.0.0.1:1", timeoutMs: 500 },
    });
    try {
      const introspection = await fetch(`http://localhost:${proxied.port}/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "{ __schema { queryType { name } } }" }),
      });
      const body = (await introspection.json()) as {
        data?: { __schema?: { queryType?: { name?: string } } };
        errors?: unknown;
      };
      expect(body.errors).toBeUndefined();
      expect(body.data?.__schema?.queryType?.name).toBe("Query");

      const normal = await fetch(`http://localhost:${proxied.port}/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "{ hello }" }),
      });
      const normalBody = (await normal.json()) as { errors?: Array<{ message: string }> };
      expect(normalBody.errors?.[0]?.message).toContain("proxy request failed");
    } finally {
      proxied.stop();
    }
  });
});

describe("introspection-only detection", () => {
  test("accepts meta fields and rejects a mixed selection", () => {
    expect(isIntrospectionOnly(parse("{ __schema { queryType { name } } }"), null)).toBe(true);
    expect(isIntrospectionOnly(parse("{ __typename }"), null)).toBe(true);
    expect(isIntrospectionOnly(parse("{ __typename hello }"), null)).toBe(false);
    expect(isIntrospectionOnly(parse("{ hello }"), null)).toBe(false);
  });
});

describe("starter query", () => {
  test("skips root fields with required arguments", () => {
    const schema = buildExecutableSchema(`
      type Query {
        search(term: String!): [String!]!
        hello: String!
      }
    `);
    expect(starterQuery(schema)).toContain("hello");
    expect(starterQuery(schema)).not.toContain("search");
  });

  test("falls back to __typename when every root field needs arguments", () => {
    const schema = buildExecutableSchema(`
      type Query {
        search(term: String!): [String!]!
      }
    `);
    expect(starterQuery(schema)).toBe("{ __typename }");
  });
});
