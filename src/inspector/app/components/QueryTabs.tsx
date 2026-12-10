import type { QueryTab } from "../hooks/useWorkspace.ts";

interface Props {
  tabs: QueryTab[];
  activeId: string;
  onSelect(id: string): void;
  onAdd(): void;
  onClose(id: string): void;
}

export function QueryTabs({ tabs, activeId, onSelect, onAdd, onClose }: Props) {
  return (
    <div className="editor-tabs">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={tab.id === activeId ? "query-tab active" : "query-tab"}
        >
          <button
            className="query-tab-label"
            type="button"
            title={tab.title}
            onClick={() => onSelect(tab.id)}
          >
            {tab.title}
          </button>
          {tabs.length > 1 && (
            <button
              className="query-tab-close"
              type="button"
              title={`Close ${tab.title}`}
              aria-label={`Close ${tab.title}`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(tab.id);
              }}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button
        className="query-tab-add"
        type="button"
        title="New query tab"
        aria-label="New query tab"
        onClick={onAdd}
      >
        +
      </button>
    </div>
  );
}
