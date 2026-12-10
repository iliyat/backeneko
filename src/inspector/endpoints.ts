import path from "node:path";
import {
  getOperationAST,
  introspectionFromSchema,
  parse,
  print,
  validate,
  Kind,
  type DocumentNode,
  type GraphQLError,
  type GraphQLSchema,
} from "graphql";
import { runtime } from "../runtime.ts";
import { operationMode } from "../request/intercept.ts";
import { planRequest } from "../request/proxy.ts";
import { collectRootFields, fragmentMap, mentionedRootFieldNames } from "../request/split.ts";
import { collectStatus } from "./status.ts";
import { inspectorEventsResponse } from "./events.ts";
import type {
  InspectorContext,
  InspectorOperationInfo,
  InspectorPlan,
  InspectorPlanInterceptor,
  InspectorStatus,
} from "./types.ts";

const ROOT_TYPE_BY_OPERATION: Record<"query" | "mutation" | "subscription", string> = {
  query: "Query",
  mutation: "Mutation",
  subscription: "Subscription",
};

export async function handleInspectorEndpoint(
  request: Request,
  url: URL,
  context: InspectorContext,
): Promise<Response | null> {
  switch (url.pathname) {
    case "/__backeneko/introspection":
      if (request.method !== "GET") return methodNotAllowed("GET");
      return introspection();
    case "/__backeneko/status":
      if (request.method !== "GET") return methodNotAllowed("GET");
      return status(context);
    case "/__backeneko/plan":
      if (request.method !== "POST") return methodNotAllowed("POST");
      return plan(request, context);
    case "/__backeneko/format":
      if (request.method !== "POST") return methodNotAllowed("POST");
      return format(request);
    case "/__backeneko/events":
      if (request.method !== "GET") return methodNotAllowed("GET");
      return inspectorEventsResponse(request);
    default:
      return null;
  }
}

function introspection(): Response {
  const schema = runtime.schema;
  if (!schema) return json({ error: "schema is not loaded yet" }, 503);
  return json(
    introspectionFromSchema(schema, {
      descriptions: true,
      specifiedByUrl: true,
      directiveIsRepeatable: true,
      schemaDescription: true,
      inputValueDeprecation: true,
    }),
  );
}

async function status(context: InspectorContext): Promise<Response> {
  const value: InspectorStatus = await collectStatus(context);
  return json(value);
}

async function plan(request: Request, context: InspectorContext): Promise<Response> {
  const payload = await readBody(request);
  if ("error" in payload) return json({ error: payload.error }, 400);
  const query = payload.body.query;
  if (typeof query !== "string") return json({ error: 'missing "query" field' }, 400);
  const operationName = typeof payload.body.operationName === "string" ? payload.body.operationName : null;

  const schema = runtime.schema;
  if (!schema) return json(emptyPlan("schema is not loaded yet"), 503);

  let document: DocumentNode;
  try {
    document = parse(query);
  } catch (error) {
    return json(emptyPlan(message(error)));
  }

  const operations = operationsOf(document);
  const operation = getOperationAST(document, operationName ?? undefined) ?? null;
  const effectiveName = operationName ?? operation?.name?.value ?? null;
  const mode = operationMode(runtime.interceptors, effectiveName);

  if (!operation) {
    const error = operationName
      ? `Unknown operation named "${operationName}".`
      : operations.length > 1
        ? "Must provide operation name if query contains multiple operations."
        : operations.length === 0
          ? "Must provide an operation."
          : null;
    if (error) {
      const invalid = emptyPlan(error);
      invalid.operations = operations;
      invalid.operationMode = mode;
      invalid.errors = validationErrors(schema, document);
      invalid.interceptors = runtime.interceptors.map((interceptor) => ({
        ...describeInterceptor(interceptor, null, effectiveName, []),
        candidate: false,
      }));
      return json(invalid);
    }
  }

  const route = planRequest({
    document,
    operationName,
    schema,
    overriddenRoot: runtime.modules.overriddenRoot,
    mode,
  });

  const rootFields = rootFieldNames(document, operationName);
  // Without --proxy-to there is nothing to forward to: the server answers every
  // operation locally, so the preview must say "local" even when no override
  // file exists.
  const hasProxy = context.proxy !== null;
  const localFields: string[] = [];
  const remoteFields: string[] = [];
  if (route.mode === "split" && hasProxy) {
    localFields.push(...route.localFieldNames);
    remoteFields.push(...route.remoteFieldNames);
  } else if (route.mode === "proxy" && hasProxy) {
    remoteFields.push(...rootFields);
  } else if (route.mode !== "error") {
    localFields.push(...rootFields);
  }
  const routeMode = route.mode === "error" ? "error" : hasProxy ? route.mode : "local";

  const rootTypeName = operation ? ROOT_TYPE_BY_OPERATION[operation.operation] : null;
  const overriddenFields = rootTypeName
    ? [...(runtime.modules.overriddenRoot.get(rootTypeName) ?? [])].filter((field) =>
        rootFields.includes(field),
      )
    : [];

  const result: InspectorPlan = {
    operations,
    operation: operation ? { name: operation.name?.value ?? null, type: operation.operation } : null,
    rootTypeName,
    mode: routeMode,
    operationMode: mode,
    error: route.mode === "error" ? route.error : null,
    rootFields,
    localFields,
    remoteFields,
    overriddenFields,
    interceptors: runtime.interceptors.map((interceptor) =>
      describeInterceptor(interceptor, operation, effectiveName, rootFields),
    ),
    errors: validationErrors(schema, document),
  };
  return json(result);
}

async function format(request: Request): Promise<Response> {
  const payload = await readBody(request);
  if ("error" in payload) return json({ error: payload.error }, 400);
  const query = payload.body.query;
  if (typeof query !== "string") return json({ error: 'missing "query" field' }, 400);
  try {
    return json({ query: print(parse(query)).trimEnd() });
  } catch (error) {
    return json({ error: message(error) }, 400);
  }
}

function operationsOf(document: DocumentNode): InspectorOperationInfo[] {
  const operations: InspectorOperationInfo[] = [];
  for (const definition of document.definitions) {
    if (definition.kind !== Kind.OPERATION_DEFINITION) continue;
    operations.push({ name: definition.name?.value ?? null, type: definition.operation });
  }
  return operations;
}

function rootFieldNames(document: DocumentNode, operationName: string | null): string[] {
  const operation = getOperationAST(document, operationName ?? undefined);
  if (!operation) return [];
  const fragments = fragmentMap(document);
  const fields = collectRootFields(operation, fragments);
  const names = fields
    ? fields.map((field) => field.name)
    : mentionedRootFieldNames(operation, fragments);
  return [...new Set(names)];
}

function describeInterceptor(
  interceptor: (typeof runtime.interceptors)[number],
  operation: ReturnType<typeof getOperationAST> | null,
  operationName: string | null,
  rootFields: string[],
): InspectorPlanInterceptor {
  const hooks: InspectorPlanInterceptor["hooks"] = [];
  for (const hook of ["match", "before", "after"] as const) {
    if (interceptor[hook]) hooks.push(hook);
  }

  const fieldScope =
    operation?.operation === "query"
      ? "query"
      : operation?.operation === "mutation"
        ? "mutation"
        : null;
  const candidate =
    interceptor.scope === "operation"
      ? interceptor.name === (operationName ?? "default")
      : interceptor.scope === fieldScope && rootFields.includes(interceptor.name);

  return {
    scope: interceptor.scope,
    name: interceptor.name,
    file: displayPath(interceptor.file),
    mode: interceptor.mode ?? null,
    hooks,
    candidate,
  };
}

function displayPath(file: string): string {
  return path.relative(process.cwd(), file).split(path.sep).join("/");
}

function validationErrors(
  schema: GraphQLSchema,
  document: DocumentNode,
): InspectorPlan["errors"] {
  try {
    return validate(schema, document).map((error: GraphQLError) => ({
      message: error.message,
      locations: error.locations?.map((location) => ({
        line: location.line,
        column: location.column,
      })),
    }));
  } catch (error) {
    return [{ message: message(error) }];
  }
}

function emptyPlan(error: string): InspectorPlan {
  return {
    operations: [],
    operation: null,
    rootTypeName: null,
    mode: "error",
    operationMode: "auto",
    error,
    rootFields: [],
    localFields: [],
    remoteFields: [],
    overriddenFields: [],
    interceptors: [],
    errors: [],
  };
}

async function readBody(
  request: Request,
): Promise<{ body: Record<string, unknown> } | { error: string }> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch (error) {
    return { error: `invalid JSON body: ${message(error)}` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "expected a JSON object" };
  }
  return { body: parsed as Record<string, unknown> };
}

function methodNotAllowed(method: string): Response {
  return new Response(JSON.stringify({ error: `method not allowed, use ${method}` }), {
    status: 405,
    headers: { "content-type": "application/json; charset=utf-8", allow: method },
  });
}

function json(payload: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(payload), {
    status: statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
