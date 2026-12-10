import type { ReactNode } from "react";
import type { GraphQLSchema } from "graphql";
import type { InspectorPlan, InspectorStatus } from "../../types.ts";
import type { PanelName, PanelState } from "../hooks/usePanelState.ts";
import { InterceptorsPanel, OverridesPanel, ProxyPanel } from "./DetailsPanels.tsx";
import { SchemaDocs } from "./SchemaDocs.tsx";

interface Props {
  status: InspectorStatus | null;
  plan: InspectorPlan | null;
  schema: GraphQLSchema | null;
  panels: PanelState;
  onPanelToggle(name: PanelName, open: boolean): void;
  onInsert(snippet: string, cursorOffset?: number): void;
  onCloseDrawer(): void;
}

export function Sidebar({
  status,
  plan,
  schema,
  panels,
  onPanelToggle,
  onInsert,
  onCloseDrawer,
}: Props) {
  return (
    <aside id="sidebar" className="sidebar">
      <div className="drawer-head">
        <span>Panels</span>
        <button
          id="close-panels"
          className="ghost icon"
          type="button"
          aria-label="Close panels"
          onClick={onCloseDrawer}
        >
          ×
        </button>
      </div>

      <div className="sidebar-column sidebar-main">
        <Panel
          name="overrides"
          title="Overrides"
          bodyId="panel-overrides"
          open={panels.overrides}
          onToggle={onPanelToggle}
        >
          <OverridesPanel status={status} />
        </Panel>
        <Panel
          name="interceptors"
          title="Interceptors"
          bodyId="panel-interceptors"
          open={panels.interceptors}
          onToggle={onPanelToggle}
        >
          <InterceptorsPanel status={status} plan={plan} />
        </Panel>
        <Panel
          name="proxy"
          title="Proxy"
          bodyId="panel-proxy"
          open={panels.proxy}
          onToggle={onPanelToggle}
        >
          <ProxyPanel status={status} />
        </Panel>
      </div>

      <div className="sidebar-column sidebar-docs">
        <Panel
          name="schema"
          title="Schema"
          bodyId="panel-docs"
          open={panels.schema}
          onToggle={onPanelToggle}
        >
          <SchemaDocs schema={schema} onInsert={onInsert} />
        </Panel>
      </div>
    </aside>
  );
}

function Panel({
  name,
  title,
  bodyId,
  open,
  onToggle,
  children,
}: {
  name: PanelName;
  title: string;
  bodyId: string;
  open: boolean;
  onToggle(name: PanelName, open: boolean): void;
  children: ReactNode;
}) {
  return (
    <details
      className={`panel panel-${name}`}
      data-panel={name}
      open={open}
      onToggle={(event) => onToggle(name, event.currentTarget.open)}
    >
      <summary>{title}</summary>
      <div id={bodyId} className="panel-body">
        {children}
      </div>
    </details>
  );
}
