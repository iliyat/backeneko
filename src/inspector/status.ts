import { readdir } from "node:fs/promises";
import path from "node:path";
import type { GraphQLSchema } from "graphql";
import { runtime } from "../runtime.ts";
import { MODULE_EXTENSIONS } from "../workspace/bundle.ts";
import { ENTITY_DIR, GENERATED_DIR, OVERRIDE_DIR, ROOT_DIRS } from "../workspace/generate.ts";
import { DEFAULT_PROXY_TIMEOUT_MS } from "../request/proxy.ts";
import type { InspectorContext, InspectorInterceptorInfo, InspectorStatus } from "./types.ts";

export async function collectStatus(context: InspectorContext): Promise<InspectorStatus> {
  const schema = runtime.schema;
  const workspace = context.workspace;

  const roots: InspectorStatus["roots"] = [];
  const overrideRoots: InspectorStatus["overrides"]["roots"] = [];
  let generatedRoots = 0;

  for (const [typeName, folder] of Object.entries(ROOT_DIRS)) {
    const type = rootType(schema, typeName);
    const overrideFiles = workspace
      ? await listModules(path.join(workspace.dir, OVERRIDE_DIR, folder))
      : new Map<string, string>();
    const generatedFiles = workspace
      ? await listModules(path.join(workspace.dir, GENERATED_DIR, folder))
      : new Map<string, string>();
    generatedRoots += generatedFiles.size;

    roots.push({
      typeName,
      fields: (type ? Object.values(type.getFields()) : []).map((field) => {
        const overrideFile = overrideFiles.get(field.name);
        return {
          name: field.name,
          override: overrideFile !== undefined,
          overrideFile: overrideFile ? displayPath(overrideFile) : null,
        };
      }),
    });

    for (const [field, file] of overrideFiles) {
      overrideRoots.push({
        typeName,
        field,
        file: displayPath(file),
        stale: type?.getFields()[field] === undefined,
      });
    }
  }

  const entityOverrideFiles = workspace
    ? await listModules(path.join(workspace.dir, OVERRIDE_DIR, ENTITY_DIR))
    : new Map<string, string>();
  const entityGeneratedFiles = workspace
    ? await listModules(path.join(workspace.dir, GENERATED_DIR, ENTITY_DIR))
    : new Map<string, string>();

  const entityOverrides = [...entityOverrideFiles].map(([name, file]) => ({
    name,
    file: displayPath(file),
    stale: schema ? schema.getType(name) === undefined : false,
  }));

  return {
    workspace: workspace
      ? {
          dir: displayPath(workspace.dir),
          source: workspace.source ? displayPath(workspace.source) : null,
        }
      : null,
    validate: context.validate,
    proxy: context.proxy
      ? {
          target: context.proxy.target,
          timeoutMs: context.proxy.timeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS,
        }
      : null,
    schema: {
      queryType: schema?.getQueryType()?.name ?? null,
      typeCount: schema ? Object.keys(schema.getTypeMap()).length : 0,
    },
    roots,
    overrides: {
      roots: overrideRoots,
      entities: entityOverrides,
      counts: { roots: overrideRoots.length, entities: entityOverrides.length },
    },
    generated: { roots: generatedRoots, entities: entityGeneratedFiles.size },
    interceptors: runtime.interceptors.map((interceptor) => describeInterceptor(interceptor, schema)),
  };
}

function describeInterceptor(
  interceptor: (typeof runtime.interceptors)[number],
  schema: GraphQLSchema | null,
): InspectorInterceptorInfo {
  const hooks: InspectorInterceptorInfo["hooks"] = [];
  for (const hook of ["match", "before", "after"] as const) {
    if (interceptor[hook]) hooks.push(hook);
  }

  let unused: string | null = null;
  if (interceptor.scope !== "operation") {
    const type =
      interceptor.scope === "query" ? schema?.getQueryType() : schema?.getMutationType();
    if (type && type.getFields()[interceptor.name] === undefined) {
      unused = `${type.name}.${interceptor.name} is not in the schema`;
    }
  }

  return {
    scope: interceptor.scope,
    name: interceptor.name,
    file: displayPath(interceptor.file),
    mode: interceptor.mode ?? null,
    hooks,
    unused,
  };
}

function rootType(schema: GraphQLSchema | null, typeName: string) {
  if (!schema) return null;
  if (typeName === "Query") return schema.getQueryType();
  if (typeName === "Mutation") return schema.getMutationType();
  if (typeName === "Subscription") return schema.getSubscriptionType();
  return null;
}

async function listModules(directory: string): Promise<Map<string, string>> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const files = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.isFile() || !MODULE_EXTENSIONS.has(path.extname(entry.name))) continue;
    files.set(path.basename(entry.name, path.extname(entry.name)), path.join(directory, entry.name));
  }
  return files;
}

function displayPath(file: string): string {
  return path.relative(process.cwd(), file).split(path.sep).join("/");
}
