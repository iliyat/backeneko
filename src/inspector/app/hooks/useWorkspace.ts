import { useCallback, useEffect, useMemo, useState } from "react";

export interface QueryTab {
  id: string;
  title: string;
  query: string;
  variables: string;
  headers: string;
  operation: string;
}

interface WorkspaceState {
  active: string;
  nextSeq: number;
  tabs: QueryTab[];
}

const STORAGE_KEY = "backeneko-workspace.v1";

interface Workspace {
  tabs: QueryTab[];
  active: QueryTab;
  updateActive(patch: Partial<Pick<QueryTab, "query" | "variables" | "headers" | "operation">>): void;
  selectTab(id: string): void;
  addTab(): void;
  closeTab(id: string): void;
}

export function useWorkspace(defaultQuery: string): Workspace {
  const [state, setState] = useState<WorkspaceState>(() => loadWorkspace(defaultQuery));
  const active = useMemo(
    () => state.tabs.find((tab) => tab.id === state.active) ?? state.tabs[0]!,
    [state],
  );

  const updateActive = useCallback(
    (patch: Partial<Pick<QueryTab, "query" | "variables" | "headers" | "operation">>) => {
      setState((previous) => ({
        ...previous,
        tabs: previous.tabs.map((tab) =>
          tab.id === previous.active ? { ...tab, ...patch } : tab,
        ),
      }));
    },
    [],
  );

  const selectTab = useCallback((id: string) => {
    setState((previous) =>
      previous.tabs.some((tab) => tab.id === id) ? { ...previous, active: id } : previous,
    );
  }, []);

  const addTab = useCallback(() => {
    setState((previous) => {
      const seq = previous.nextSeq;
      const tab: QueryTab = {
        id: `tab-${seq}`,
        title: `Query ${seq}`,
        query: "",
        variables: "",
        headers: "",
        operation: "",
      };
      return { active: tab.id, nextSeq: seq + 1, tabs: [...previous.tabs, tab] };
    });
  }, []);

  const closeTab = useCallback((id: string) => {
    setState((previous) => {
      if (previous.tabs.length <= 1) return previous;
      const index = previous.tabs.findIndex((tab) => tab.id === id);
      if (index === -1) return previous;

      const tabs = previous.tabs.filter((tab) => tab.id !== id);
      let active = previous.active;
      if (active === id) {
        active = tabs[Math.min(index, tabs.length - 1)]!.id;
      }
      return { ...previous, active, tabs };
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => saveWorkspace(state), 250);
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    const flush = (): void => saveWorkspace(state);
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, [state]);

  return { tabs: state.tabs, active, updateActive, selectTab, addTab, closeTab };
}

function saveWorkspace(state: WorkspaceState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode can reject writes; the session still works.
  }
}

function loadWorkspace(defaultQuery: string): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
      if (Array.isArray(parsed.tabs)) {
        const tabs: QueryTab[] = [];
        for (const candidate of parsed.tabs) {
          if (!candidate || typeof candidate !== "object") continue;
          const record = candidate as Partial<QueryTab>;
          if (typeof record.id !== "string" || tabs.some((tab) => tab.id === record.id)) continue;
          tabs.push({
            id: record.id,
            title: typeof record.title === "string" ? record.title : `Query ${tabs.length + 1}`,
            query: typeof record.query === "string" ? record.query : "",
            variables: typeof record.variables === "string" ? record.variables : "",
            headers: typeof record.headers === "string" ? record.headers : "",
            operation: typeof record.operation === "string" ? record.operation : "",
          });
        }

        if (tabs.length > 0) {
          const active =
            typeof parsed.active === "string" && tabs.some((tab) => tab.id === parsed.active)
              ? parsed.active
              : tabs[0]!.id;
          const nextSeq =
            typeof parsed.nextSeq === "number" && Number.isFinite(parsed.nextSeq)
              ? Math.max(parsed.nextSeq, tabs.length + 1)
              : tabs.length + 1;
          return { active, nextSeq, tabs };
        }
      }
    }
  } catch {
    // Ignore malformed storage and start clean.
  }

  return {
    active: "tab-1",
    nextSeq: 2,
    tabs: [
      {
        id: "tab-1",
        title: "Query 1",
        query: defaultQuery,
        variables: "",
        headers: "",
        operation: "",
      },
    ],
  };
}
