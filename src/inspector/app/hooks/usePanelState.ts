import { useCallback, useEffect, useState } from "react";

export type PanelName = "schema" | "overrides" | "interceptors" | "proxy";
export type PanelState = Record<PanelName, boolean>;

const STORAGE_KEY = "backeneko-panels.v1";
const DEFAULTS: PanelState = {
  schema: true,
  overrides: false,
  interceptors: false,
  proxy: false,
};

interface Panels {
  state: PanelState;
  setOpen(name: PanelName, open: boolean): void;
}

export function usePanelState(): Panels {
  const [state, setState] = useState<PanelState>(loadPanels);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // The panels still toggle when storage is unavailable.
    }
  }, [state]);

  const setOpen = useCallback((name: PanelName, open: boolean) => {
    setState((previous) => (previous[name] === open ? previous : { ...previous, [name]: open }));
  }, []);

  return { state, setOpen };
}

function loadPanels(): PanelState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      schema: typeof parsed.schema === "boolean" ? parsed.schema : DEFAULTS.schema,
      overrides: typeof parsed.overrides === "boolean" ? parsed.overrides : DEFAULTS.overrides,
      interceptors:
        typeof parsed.interceptors === "boolean" ? parsed.interceptors : DEFAULTS.interceptors,
      proxy: typeof parsed.proxy === "boolean" ? parsed.proxy : DEFAULTS.proxy,
    };
  } catch {
    return DEFAULTS;
  }
}
