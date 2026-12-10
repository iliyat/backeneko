import type { InspectorStatus } from "../../types.ts";
import type { Theme } from "../hooks/useTheme.ts";
import { Badge } from "./Badge.tsx";

interface Props {
  status: InspectorStatus | null;
  theme: Theme;
  panelsOpen: boolean;
  onToggleTheme(): void;
  onRefresh(): void;
  onTogglePanels(): void;
}

export function Topbar({
  status,
  theme,
  panelsOpen,
  onToggleTheme,
  onRefresh,
  onTogglePanels,
}: Props) {
  const overrideCount = status
    ? status.overrides.counts.roots + status.overrides.counts.entities
    : 0;
  const interceptorCount = status?.interceptors.length ?? 0;

  return (
    <header className="topbar">
      <div className="brand">
        <pre className="logo">{`   /\\_/\\
  ( =.= ) ( (
  /    \\  / /
 (_|__|_)/_/`}</pre>
        <div>
          <h1>backeneko</h1>
          <p>mock GraphQL backend</p>
        </div>
      </div>
      <div className="topbar-actions">
        <div id="badges" className="badges">
          {status ? (
            status.proxy ? (
              <Badge tone="warn">proxy → {status.proxy.target}</Badge>
            ) : (
              <Badge tone="ok">local mocks</Badge>
            )
          ) : (
            <Badge>connecting…</Badge>
          )}
          {overrideCount > 0 && (
            <Badge tone="info">
              {overrideCount} override{overrideCount === 1 ? "" : "s"}
            </Badge>
          )}
          {interceptorCount > 0 && (
            <Badge tone="info">
              {interceptorCount} interceptor{interceptorCount === 1 ? "" : "s"}
            </Badge>
          )}
          {status && !status.validate && <Badge tone="warn">validation off</Badge>}
        </div>
        <button
          id="theme"
          className="ghost icon"
          type="button"
          title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
          onClick={onToggleTheme}
        >
          {theme === "light" ? "☾" : "☀"}
        </button>
        <button
          id="refresh"
          className="ghost"
          type="button"
          title="Reload the schema and workspace status"
          onClick={onRefresh}
        >
          Refresh
        </button>
        <button
          id="panels"
          className="ghost"
          type="button"
          aria-expanded={panelsOpen}
          aria-controls="sidebar"
          onClick={onTogglePanels}
        >
          Panels
        </button>
      </div>
    </header>
  );
}
