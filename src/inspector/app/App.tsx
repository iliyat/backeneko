import { useCallback, useEffect, useRef, useState } from "react";
import { formatQuery, readBootstrap, runQuery, type RunResult } from "./api.ts";
import type { EditorHandle } from "./editor.ts";
import { useInspectorData, type StatusTone } from "./hooks/useInspectorData.ts";
import { usePanelState, type PanelName } from "./hooks/usePanelState.ts";
import { useTheme } from "./hooks/useTheme.ts";
import { useWorkspace } from "./hooks/useWorkspace.ts";
import { EditorPane, type Tool } from "./components/EditorPane.tsx";
import { ResponsePane } from "./components/ResponsePane.tsx";
import { RoutePanel } from "./components/RoutePanel.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { Topbar } from "./components/Topbar.tsx";
import { copyText } from "./clipboard.ts";

const bootstrap = readBootstrap();

interface Status {
  text: string;
  tone: StatusTone;
}

export function App() {
  const workspace = useWorkspace(bootstrap.defaultQuery);
  const tab = workspace.active;
  const { theme, toggle: toggleTheme } = useTheme();
  const panels = usePanelState();
  const [tool, setTool] = useState<Tool>("variables");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [status, setStatus] = useState<Status>({ text: "loading…", tone: "muted" });
  const [result, setResult] = useState<RunResult | null>(null);
  const [responseError, setResponseError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const editorRef = useRef<EditorHandle | null>(null);
  const lastTab = useRef(tab.id);

  const onStatus = useCallback((text: string, tone: StatusTone) => {
    setStatus({ text, tone });
  }, []);

  const onInvalidOperation = useCallback(() => {
    workspace.updateActive({ operation: "" });
  }, [workspace.updateActive]);

  const inspector = useInspectorData({
    query: tab.query,
    operation: tab.operation,
    onInvalidOperation,
    onStatus,
  });

  useEffect(() => {
    document.body.classList.toggle("drawer-open", drawerOpen);
    return () => document.body.classList.remove("drawer-open");
  }, [drawerOpen]);

  useEffect(() => {
    if (inspector.schema) editorRef.current?.setSchema(inspector.schema);
  }, [inspector.schema]);

  useEffect(() => {
    if (lastTab.current === tab.id) return;
    lastTab.current = tab.id;
    editorRef.current?.setValue(tab.query);
    editorRef.current?.focus();
  }, [tab.id]);

  const insertSnippet = useCallback(
    (snippet: string, cursorOffset?: number) => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.insert(snippet, cursorOffset);
      workspace.updateActive({ query: editor.getValue() });
      setDrawerOpen(false);
    },
    [workspace.updateActive],
  );

  const handleRun = useCallback(async () => {
    if (running) return;

    const query = tab.query;
    if (!query.trim()) {
      setStatus({ text: "query is empty", tone: "error" });
      return;
    }

    let variables: unknown;
    if (tab.variables.trim()) {
      try {
        variables = JSON.parse(tab.variables);
      } catch (error) {
        setTool("variables");
        setStatus({ text: `variables: ${messageOf(error)}`, tone: "error" });
        return;
      }
    }

    let headers: Record<string, string> = {};
    if (tab.headers.trim()) {
      try {
        const parsed: unknown = JSON.parse(tab.headers);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("expected a JSON object");
        }
        headers = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
        );
      } catch (error) {
        setTool("headers");
        setStatus({ text: `headers: ${messageOf(error)}`, tone: "error" });
        return;
      }
    }

    setRunning(true);
    setResponseError(null);
    setResult(null);
    setStatus({ text: "running…", tone: "muted" });

    try {
      const next = await runQuery(query, variables, headers, tab.operation || null);
      setResult(next);
      setStatus({ text: "done", tone: next.status < 400 ? "ok" : "error" });
    } catch (error) {
      setResult(null);
      setResponseError(messageOf(error));
      setStatus({ text: "request failed", tone: "error" });
    } finally {
      setRunning(false);
      inspector.refreshPlan();
    }
  }, [running, tab, inspector.refreshPlan]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void handleRun();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [handleRun]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const handlePrettify = useCallback(async () => {
    try {
      const formatted = await formatQuery(tab.query);
      workspace.updateActive({ query: formatted });
      editorRef.current?.setValue(formatted);
      setStatus({ text: "formatted", tone: "ok" });
    } catch (error) {
      setStatus({ text: messageOf(error), tone: "error" });
    }
  }, [tab.query, workspace.updateActive]);

  const handleCopy = useCallback(async (text: string) => {
    try {
      await copyText(text);
      setStatus({ text: "copied", tone: "ok" });
    } catch {
      setStatus({ text: "copy failed", tone: "error" });
    }
  }, []);

  const handlePanelToggle = useCallback(
    (name: PanelName, open: boolean) => panels.setOpen(name, open),
    [panels.setOpen],
  );

  return (
    <>
      <Topbar
        status={inspector.status}
        theme={theme}
        panelsOpen={drawerOpen}
        onToggleTheme={toggleTheme}
        onRefresh={() => void inspector.refreshAll()}
        onTogglePanels={() => setDrawerOpen((open) => !open)}
      />

      <main className="layout">
        <EditorPane
          tabs={workspace.tabs}
          tab={tab}
          editorRef={editorRef}
          tool={tool}
          status={status}
          operations={inspector.operations}
          onSelectTab={workspace.selectTab}
          onAddTab={workspace.addTab}
          onCloseTab={workspace.closeTab}
          onQueryChange={(query) => workspace.updateActive({ query })}
          onToolChange={setTool}
          onVariablesChange={(variables) => workspace.updateActive({ variables })}
          onHeadersChange={(headers) => workspace.updateActive({ headers })}
          onOperationChange={(operation) => workspace.updateActive({ operation })}
          onRun={() => void handleRun()}
          onPrettify={() => void handlePrettify()}
        />

        <ResponsePane
          result={result}
          error={responseError}
          running={running}
          onCopy={(text) => void handleCopy(text)}
          route={
            <RoutePanel
              plan={inspector.plan}
              planError={inspector.planError}
              status={inspector.status}
            />
          }
        />

        <Sidebar
          status={inspector.status}
          plan={inspector.plan}
          schema={inspector.schema}
          panels={panels.state}
          onPanelToggle={handlePanelToggle}
          onInsert={insertSnippet}
          onCloseDrawer={() => setDrawerOpen(false)}
        />
      </main>

      <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
    </>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
