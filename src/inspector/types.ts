interface InspectorProxy {
  target: string;
  timeoutMs?: number;
}

export interface InspectorContext {
  proxy: InspectorProxy | null;
  validate: boolean;
  workspace: { dir: string; source: string | null } | null;
}

interface InspectorField {
  name: string;
  override: boolean;
  overrideFile: string | null;
}

export interface InspectorInterceptorInfo {
  scope: "query" | "mutation" | "operation";
  name: string;
  file: string;
  mode: "auto" | "proxy" | "local" | null;
  hooks: Array<"match" | "before" | "after">;
  unused: string | null;
}

export interface InspectorStatus {
  workspace: { dir: string; source: string | null } | null;
  validate: boolean;
  proxy: { target: string; timeoutMs: number } | null;
  schema: {
    queryType: string | null;
    typeCount: number;
  };
  roots: Array<{ typeName: string; fields: InspectorField[] }>;
  overrides: {
    roots: Array<{ typeName: string; field: string; file: string; stale: boolean }>;
    entities: Array<{ name: string; file: string; stale: boolean }>;
    counts: { roots: number; entities: number };
  };
  generated: { roots: number; entities: number };
  interceptors: InspectorInterceptorInfo[];
}

export interface InspectorOperationInfo {
  name: string | null;
  type: "query" | "mutation" | "subscription";
}

export interface InspectorPlanInterceptor {
  scope: "query" | "mutation" | "operation";
  name: string;
  file: string;
  mode: "auto" | "proxy" | "local" | null;
  hooks: Array<"match" | "before" | "after">;
  candidate: boolean;
}

export interface InspectorPlan {
  operations: InspectorOperationInfo[];
  operation: InspectorOperationInfo | null;
  rootTypeName: string | null;
  mode: "local" | "proxy" | "split" | "error";
  operationMode: "auto" | "proxy" | "local";
  error: string | null;
  rootFields: string[];
  localFields: string[];
  remoteFields: string[];
  overriddenFields: string[];
  interceptors: InspectorPlanInterceptor[];
  errors: Array<{ message: string; locations?: Array<{ line: number; column: number }> }>;
}
