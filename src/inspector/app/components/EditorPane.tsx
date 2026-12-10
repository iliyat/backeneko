import type { RefObject } from "react";
import type { InspectorOperationInfo } from "../../types.ts";
import type { QueryTab } from "../hooks/useWorkspace.ts";
import type { EditorHandle } from "../editor.ts";
import type { StatusTone } from "../hooks/useInspectorData.ts";
import { GraphQLEditor } from "./GraphQLEditor.tsx";
import { QueryTabs } from "./QueryTabs.tsx";

export type Tool = "variables" | "headers";

interface Props {
  tabs: QueryTab[];
  tab: QueryTab;
  editorRef: RefObject<EditorHandle | null>;
  tool: Tool;
  status: { text: string; tone: StatusTone };
  operations: InspectorOperationInfo[];
  onSelectTab(id: string): void;
  onAddTab(): void;
  onCloseTab(id: string): void;
  onQueryChange(query: string): void;
  onToolChange(tool: Tool): void;
  onVariablesChange(value: string): void;
  onHeadersChange(value: string): void;
  onOperationChange(value: string): void;
  onRun(): void;
  onPrettify(): void;
}

export function EditorPane({
  tabs,
  tab,
  editorRef,
  tool,
  status,
  operations,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onQueryChange,
  onToolChange,
  onVariablesChange,
  onHeadersChange,
  onOperationChange,
  onRun,
  onPrettify,
}: Props) {
  return (
    <section className="panel editor-pane">
      <QueryTabs
        tabs={tabs}
        activeId={tab.id}
        onSelect={onSelectTab}
        onAdd={onAddTab}
        onClose={onCloseTab}
      />
      <div className="editor-toolbar">
        <button className="primary" type="button" onClick={onRun}>
          Run <kbd>⌘↵</kbd>
        </button>
        <button className="ghost" type="button" onClick={onPrettify}>
          Prettify
        </button>
        <label className="op-select">
          operation
          <select
            id="operation"
            value={tab.operation}
            onChange={(event) => onOperationChange(event.target.value)}
          >
            <option value="">auto</option>
            {operations.map(
              (operation) =>
                operation.name !== null && (
                  <option key={operation.name} value={operation.name}>
                    {operation.type} {operation.name}
                  </option>
                ),
            )}
          </select>
        </label>
        <span id="request-status" className={`status status-${status.tone}`}>
          {status.text}
        </span>
      </div>

      <GraphQLEditor
        ref={editorRef}
        initialValue={tab.query}
        onChange={() => onQueryChange(editorRef.current?.getValue() ?? "")}
      />

      <div className="tools">
        <button
          className={tool === "variables" ? "tab active" : "tab"}
          data-tool="variables"
          type="button"
          onClick={() => onToolChange("variables")}
        >
          Variables
        </button>
        <button
          className={tool === "headers" ? "tab active" : "tab"}
          data-tool="headers"
          type="button"
          onClick={() => onToolChange("headers")}
        >
          Headers
        </button>
      </div>
      <textarea
        id="variables"
        className={tool === "variables" ? "tool-input" : "tool-input hidden"}
        spellCheck={false}
        placeholder='{ "id": "1", "limit": 10 }'
        value={tab.variables}
        onChange={(event) => onVariablesChange(event.target.value)}
      />
      <textarea
        id="headers"
        className={tool === "headers" ? "tool-input" : "tool-input hidden"}
        spellCheck={false}
        placeholder='{ "authorization": "Bearer …" }'
        value={tab.headers}
        onChange={(event) => onHeadersChange(event.target.value)}
      />
    </section>
  );
}
