import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildASTSchema,
  isObjectType,
  parse,
  type GraphQLField,
  type GraphQLSchema,
} from "graphql";
import { withMockDirectives } from "../schema/directives.ts";
import { renderInputField, renderTypeRef, schemaQualifier } from "../schema/ts-types.ts";
import { displayPath } from "../log.ts";
import { moduleFiles } from "./bundle.ts";
import {
  ENTITY_DIR,
  GENERATED_DIR,
  INTERCEPT_DIR,
  OVERRIDE_DIR,
  ROOT_DIRS,
  ensureWorkspaceFiles,
  mockableTypes,
} from "./generate.ts";

// `backeneko generate` creates user-owned files from the workspace schema: an
// override starts as a copy of the generated file it replaces, an interceptor
// as a typed skeleton of the field or operation it hooks.
export type ScaffoldWhat = "override" | "intercept";
export type ScaffoldKind = typeof ENTITY_DIR | "queries" | "mutations" | "subscriptions" | "operations";

export const SCAFFOLD_WHATS: readonly ScaffoldWhat[] = ["override", "intercept"];

// Interceptors hook root fields and operations; entity mocks have nothing to
// intercept and subscriptions have no transport yet.
export const SCAFFOLD_KINDS: Record<ScaffoldWhat, readonly ScaffoldKind[]> = {
  override: [ENTITY_DIR, ...Object.values(ROOT_DIRS)],
  intercept: ["queries", "mutations", "operations"],
};

const WHAT_DIRS: Record<ScaffoldWhat, string> = {
  override: OVERRIDE_DIR,
  intercept: INTERCEPT_DIR,
};

const KIND_ALIASES: Record<string, ScaffoldKind> = {
  [ENTITY_DIR]: ENTITY_DIR,
  entity: ENTITY_DIR,
  queries: "queries",
  query: "queries",
  mutations: "mutations",
  mutation: "mutations",
  subscriptions: "subscriptions",
  subscription: "subscriptions",
  operations: "operations",
  operation: "operations",
};

const MAX_SUGGESTIONS = 5;
const GRAPHQL_NAME = /^[_A-Za-z][_0-9A-Za-z]*$/;

export interface ScaffoldSpec {
  kind: ScaffoldKind;
  // null leaves the name to be picked interactively.
  name: string | null;
}

export interface ScaffoldTarget {
  kind: ScaffoldKind;
  name: string;
}

export function isNamedTarget(spec: ScaffoldSpec): spec is ScaffoldTarget {
  return spec.name !== null;
}

// `entities/User` names a file; a bare `entities` only fixes the kind.
export function parseSpecs(what: ScaffoldWhat, specs: readonly string[]): ScaffoldSpec[] {
  return specs.map((spec) => {
    const [rawKind, ...rest] = spec.trim().split("/");
    const kind = KIND_ALIASES[(rawKind ?? "").toLowerCase()];
    if (kind === undefined || rest.length > 1) {
      throw new Error(`expected <kind>/<name>, got "${spec}"`);
    }
    if (!SCAFFOLD_KINDS[what].includes(kind)) throw new Error(unsupportedKind(what, kind));
    return { kind, name: rest[0] || null };
  });
}

function unsupportedKind(what: ScaffoldWhat, kind: ScaffoldKind): string {
  if (what === "intercept" && kind === "subscriptions") {
    return "intercept/subscriptions is not supported yet";
  }
  const kinds = SCAFFOLD_KINDS[what];
  return `${what} supports ${list(kinds)}; got "${kind}"`;
}

function list(items: readonly string[]): string {
  const last = items[items.length - 1];
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${last}`;
}

export async function loadWorkspaceSchema(dir: string): Promise<GraphQLSchema> {
  const sdl = await readFile(path.join(dir, "schema.graphql"), "utf8").catch(() => null);
  if (sdl === null) {
    throw new Error(
      `no workspace found at ${displayPath(dir)} — run backeneko serve --source=<schema-directory> first`,
    );
  }
  return buildASTSchema(withMockDirectives(parse(sdl)));
}

function kindNames(schema: GraphQLSchema, kind: ScaffoldKind): string[] {
  const names =
    kind === ENTITY_DIR
      ? mockableTypes(schema).map((type) => type.name)
      : rootFields(schema, kind);
  return names.sort((a, b) => a.localeCompare(b));
}

function rootFields(schema: GraphQLSchema, kind: ScaffoldKind): string[] {
  const typeName = rootTypeName(kind);
  const type = typeName === null ? undefined : schema.getType(typeName);
  return type && isObjectType(type)
    ? Object.values(type.getFields()).map((field) => field.name)
    : [];
}

function rootTypeName(kind: ScaffoldKind): string | null {
  return Object.entries(ROOT_DIRS).find(([, directory]) => directory === kind)?.[0] ?? null;
}

function rootField(schema: GraphQLSchema, kind: ScaffoldKind, name: string): GraphQLField<unknown, unknown> {
  const typeName = rootTypeName(kind) ?? "";
  const type = schema.getType(typeName);
  const field = type && isObjectType(type) ? type.getFields()[name] : undefined;
  if (!field) throw new Error(`unknown ${kindLabel(kind)} "${name}"`);
  return field;
}

export interface ScaffoldCandidate {
  name: string;
  // A module file with this name already exists in the target directory.
  exists: boolean;
}

export async function listCandidates(
  dir: string,
  what: ScaffoldWhat,
  kind: ScaffoldKind,
  schema: GraphQLSchema,
): Promise<ScaffoldCandidate[]> {
  const existing = await existingNames(dir, what, kind);
  return kindNames(schema, kind).map((name) => ({ name, exists: existing.has(name) }));
}

async function existingNames(
  dir: string,
  what: ScaffoldWhat,
  kind: ScaffoldKind,
): Promise<Set<string>> {
  const entries = await moduleFiles(path.join(dir, WHAT_DIRS[what], kind)).catch(() => []);
  return new Set(entries.map((entry) => path.basename(entry.name, path.extname(entry.name))));
}

export interface ScaffoldKindChoice {
  kind: ScaffoldKind;
  // null for `operations`, whose names are not part of the schema.
  count: number | null;
}

// Leaves out the kinds the schema cannot fill, such as subscriptions without
// a Subscription type.
export async function listKinds(
  dir: string,
  what: ScaffoldWhat,
  schema: GraphQLSchema,
): Promise<ScaffoldKindChoice[]> {
  const choices = await Promise.all(
    SCAFFOLD_KINDS[what].map(async (kind) => ({
      kind,
      count:
        kind === "operations" ? null : (await listCandidates(dir, what, kind, schema)).length,
    })),
  );
  return choices.filter((choice) => choice.count !== 0);
}

function resolveName(names: readonly string[], kind: ScaffoldKind, name: string): string {
  if (names.length === 0) throw emptyKindError(kind);

  const wanted = name.toLowerCase();
  const exact = names.find((candidate) => candidate.toLowerCase() === wanted);
  if (exact !== undefined) return exact;

  const suggestions = names.filter((candidate) => candidate.toLowerCase().includes(wanted));
  const hint =
    suggestions.length === 0
      ? ""
      : ` — did you mean ${suggestions.slice(0, MAX_SUGGESTIONS).join(", ")}?`;
  throw new Error(`unknown ${kindLabel(kind)} "${name}"${hint}`);
}

export function emptyKindError(kind: ScaffoldKind): Error {
  const root = rootTypeName(kind);
  return new Error(root === null ? "the schema has no entity types" : `the schema has no ${root} type`);
}

export function isOperationName(name: string): boolean {
  return GRAPHQL_NAME.test(name);
}

function operationName(name: string): string {
  if (!isOperationName(name)) throw new Error(`invalid operation name "${name}"`);
  return name;
}

export function kindLabel(kind: ScaffoldKind): string {
  return kind.replace(/ies$/, "y").replace(/s$/, "");
}

export function scaffoldPath(dir: string, what: ScaffoldWhat, kind: ScaffoldKind, name: string): string {
  return path.join(dir, WHAT_DIRS[what], kind, `${name}.ts`);
}

export function interceptFieldTemplate(
  typeName: string,
  field: GraphQLField<unknown, unknown>,
): string {
  const variables = field.args.map((argument) => `  ${renderInputField(argument, schemaQualifier)}`);
  const typed = variables.length > 0;
  const parameter = typed ? "<Variables>" : "";

  return [
    "/**",
    ` * Interceptor for ${typeName}.${field.name}.`,
    " * before(payload, ctx) rewrites the outgoing payload, after(result, ctx) the response;",
    " * export match(ctx) to skip both hooks for a request.",
    " */",
    ...(typed ? ["type Variables = {", ...variables, "};"] : []),
    `type Context = Backeneko.Intercept.Context${parameter};`,
    `type Result = Backeneko.Intercept.Result<{ ${field.name}: ${renderTypeRef(field.type, schemaQualifier)} }>;`,
    "",
    "export function before(",
    `  payload: Backeneko.Proxy.Payload${parameter},`,
    "  _ctx: Context,",
    `): Backeneko.Proxy.Payload${parameter} {`,
    "  return payload;",
    "}",
    "",
    "export function after(result: Result, _ctx: Context): Result {",
    "  return result;",
    "}",
    "",
  ].join("\n");
}

export function interceptOperationTemplate(name: string): string {
  return [
    "/**",
    ` * Interceptor for operation "${name}".`,
    " * before(payload, ctx) rewrites the outgoing payload, after(result, ctx) the response;",
    " * export match(ctx) to skip both hooks for a request.",
    " */",
    "type Context = Backeneko.Intercept.Context;",
    "type Result = Backeneko.Intercept.Result;",
    "",
    '// "auto" routes every root field on its own, "proxy" sends the whole operation upstream,',
    '// "local" answers it from the mocks.',
    'export const mode: Backeneko.Intercept.Mode = "auto";',
    "",
    "export function before(payload: Backeneko.Proxy.Payload, _ctx: Context): Backeneko.Proxy.Payload {",
    "  return payload;",
    "}",
    "",
    "export function after(result: Result, _ctx: Context): Result {",
    "  return result;",
    "}",
    "",
  ].join("\n");
}

export interface ScaffoldResult {
  // Paths are relative to the workspace directory.
  created: string[];
  // Files that already exist and were kept for lacking --force.
  skipped: string[];
}

export async function scaffold(options: {
  dir: string;
  what: ScaffoldWhat;
  targets: readonly ScaffoldTarget[];
  force: boolean;
  schema?: GraphQLSchema;
}): Promise<ScaffoldResult> {
  const { dir, what, targets, force } = options;
  const schema = options.schema ?? (await loadWorkspaceSchema(dir));
  const names = new Map<ScaffoldKind, string[]>();
  const existing = new Map<ScaffoldKind, Set<string>>();
  const seen = new Set<string>();
  const pending: Array<{ file: string; relative: string; content: string }> = [];
  const result: ScaffoldResult = { created: [], skipped: [] };

  // Everything is resolved and rendered before the first write, so an invalid
  // target leaves the workspace untouched.
  for (const target of targets) {
    const { kind } = target;
    if (!SCAFFOLD_KINDS[what].includes(kind)) throw new Error(unsupportedKind(what, kind));
    const available = names.get(kind) ?? kindNames(schema, kind);
    names.set(kind, available);

    const name =
      kind === "operations" ? operationName(target.name) : resolveName(available, kind, target.name);
    const file = scaffoldPath(dir, what, kind, name);
    const relative = path.relative(dir, file);
    if (seen.has(relative)) continue;
    seen.add(relative);

    const taken = existing.get(kind) ?? (await existingNames(dir, what, kind));
    existing.set(kind, taken);
    if (taken.has(name) && !force) {
      result.skipped.push(relative);
      continue;
    }
    pending.push({ file, relative, content: await contentFor(dir, what, kind, name, schema) });
  }

  if (pending.length > 0) {
    // Keep workspace tsconfig/types in sync so generated scaffold files type-check.
    await ensureWorkspaceFiles(dir, schema);
    for (const entry of pending) {
      await mkdir(path.dirname(entry.file), { recursive: true });
      await writeFile(entry.file, entry.content, "utf8");
      result.created.push(entry.relative);
    }
  }
  return result;
}

async function contentFor(
  dir: string,
  what: ScaffoldWhat,
  kind: ScaffoldKind,
  name: string,
  schema: GraphQLSchema,
): Promise<string> {
  if (what === "intercept") {
    return kind === "operations"
      ? interceptOperationTemplate(name)
      : interceptFieldTemplate(rootTypeName(kind) ?? "", rootField(schema, kind, name));
  }

  const source = path.join(dir, GENERATED_DIR, kind, `${name}.ts`);
  const content = await readFile(source, "utf8").catch(() => null);
  if (content === null) {
    throw new Error(
      `no generated file for ${kindLabel(kind)} "${name}" — regenerate the workspace with backeneko serve --source=<schema-directory>`,
    );
  }
  return content;
}
