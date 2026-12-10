import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildClientSchema,
  type GraphQLSchema,
  type IntrospectionQuery,
} from "graphql";
import type {
  InspectorOperationInfo,
  InspectorPlan,
  InspectorStatus,
} from "../../types.ts";
import {
  fetchIntrospection,
  fetchPlan,
  fetchStatus,
  subscribeInspectorEvents,
} from "../api.ts";

export type StatusTone = "ok" | "error" | "muted";

interface InspectorData {
  status: InspectorStatus | null;
  schema: GraphQLSchema | null;
  plan: InspectorPlan | null;
  planError: string | null;
  operations: InspectorOperationInfo[];
  refreshAll(notice?: string): Promise<void>;
  refreshPlan(): void;
}

interface Options {
  query: string;
  operation: string;
  onInvalidOperation(): void;
  onStatus(text: string, tone: StatusTone): void;
}

const PLAN_DEBOUNCE_MS = 300;
const RELOAD_DEBOUNCE_MS = 250;

export function useInspectorData(options: Options): InspectorData {
  const { query, operation, onInvalidOperation, onStatus } = options;
  const [status, setStatus] = useState<InspectorStatus | null>(null);
  const [schema, setSchema] = useState<GraphQLSchema | null>(null);
  const [plan, setPlan] = useState<InspectorPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [operations, setOperations] = useState<InspectorOperationInfo[]>([]);
  const [planNonce, setPlanNonce] = useState(0);

  const refreshToken = useRef(0);
  const planToken = useRef(0);
  const reloadTimer = useRef<number | undefined>(undefined);
  const latestQuery = useRef(query);
  const latestOperation = useRef(operation);
  latestQuery.current = query;
  latestOperation.current = operation;

  const refreshAll = useCallback(
    async (notice?: string): Promise<void> => {
      const token = ++refreshToken.current;
      onStatus("loading schema…", "muted");
      try {
        const [nextStatus, introspection] = await Promise.all([
          fetchStatus(),
          fetchIntrospection(),
        ]);
        if (token !== refreshToken.current) return;

        setStatus(nextStatus);
        setSchema(buildClientSchema(introspection as IntrospectionQuery));
        setPlanNonce((value) => value + 1);
        onStatus(notice ?? "ready", "ok");
      } catch (error) {
        if (token !== refreshToken.current) return;
        onStatus(error instanceof Error ? error.message : String(error), "error");
      }
    },
    [onStatus],
  );

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const source = subscribeInspectorEvents((event) => {
      if (reloadTimer.current !== undefined) window.clearTimeout(reloadTimer.current);
      reloadTimer.current = window.setTimeout(() => {
        reloadTimer.current = undefined;
        void refreshAll(`reloaded (${event.kind})`);
      }, RELOAD_DEBOUNCE_MS);
    });
    return () => {
      source.close();
      if (reloadTimer.current !== undefined) window.clearTimeout(reloadTimer.current);
    };
  }, [refreshAll]);

  useEffect(() => {
    const token = ++planToken.current;
    setPlanError(null);

    if (!query.trim()) {
      setPlan(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const next = await fetchPlan({
            query,
            operationName: operation || null,
          });
          if (token !== planToken.current) return;
          if (latestQuery.current !== query || latestOperation.current !== operation) return;

          setPlan(next);
          setPlanError(null);
          if (next.operations.length > 0) {
            setOperations(next.operations);
            if (operation && !next.operations.some((candidate) => candidate.name === operation)) {
              onInvalidOperation();
            }
          }
        } catch (error) {
          if (token !== planToken.current) return;
          setPlan(null);
          setPlanError(error instanceof Error ? error.message : String(error));
        }
      })();
    }, PLAN_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [query, operation, planNonce, onInvalidOperation]);

  const refreshPlan = useCallback(() => {
    setPlanNonce((value) => value + 1);
  }, []);

  return { status, schema, plan, planError, operations, refreshAll, refreshPlan };
}
