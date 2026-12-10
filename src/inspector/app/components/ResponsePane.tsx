import type { ReactNode } from "react";
import type { RunResult } from "../api.ts";
import { tokenizeJson } from "../json.ts";

interface Props {
  result: RunResult | null;
  error: string | null;
  running: boolean;
  route: ReactNode;
  onCopy(text: string): void;
}

export function ResponsePane({ result, error, running, route, onCopy }: Props) {
  const errors = result ? errorCount(result.body) : 0;
  const hasErrors = Boolean(error) || errors > 0 || (result?.status ?? 0) >= 400;

  let meta = "ready";
  if (running) meta = "running…";
  else if (error) meta = "request failed";
  else if (result) {
    meta = [
      `HTTP ${result.status}`,
      `${result.ms} ms`,
      formatBytes(result.bytes),
      errors > 0 ? `${errors} error${errors === 1 ? "" : "s"}` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");
  }

  return (
    <section className="panel response-pane">
      <div className="response-toolbar">
        <span
          id="response-meta"
          className={
            error || hasErrors
              ? "response-meta bad"
              : running || !result
                ? "response-meta muted"
                : "response-meta ok"
          }
        >
          {meta}
        </span>
        <button className="ghost" type="button" onClick={() => onCopy(responseText(result, error))}>
          Copy
        </button>
      </div>
      <pre
        id="response"
        className={hasErrors ? "response has-errors" : "response"}
        aria-live="polite"
      >
        {running ? "" : error ? error : result ? <ResponseBody result={result} /> : "Run a query to see the response."}
      </pre>
      <div className="response-route">
        <div className="tools route-tools">
          <span className="tab active">Route</span>
        </div>
        <div id="panel-route-inline" className="panel-body response-route-body">
          {route}
        </div>
      </div>
    </section>
  );
}

function ResponseBody({ result }: { result: RunResult }) {
  if (typeof result.body === "string") return <>{result.body}</>;
  const tokens = tokenizeJson(JSON.stringify(result.body, null, 2) ?? String(result.body));
  return (
    <>
      {tokens.map((token, index) =>
        token.kind === "plain" ? (
          token.text
        ) : (
          <span key={index} className={`json-${token.kind}`}>
            {token.text}
          </span>
        ),
      )}
    </>
  );
}

function responseText(result: RunResult | null, error: string | null): string {
  if (error) return error;
  if (!result) return "";
  if (typeof result.body === "string") return result.body;
  return JSON.stringify(result.body, null, 2) ?? String(result.body);
}

function errorCount(body: unknown): number {
  if (!body || typeof body !== "object") return 0;
  const errors = (body as { errors?: unknown }).errors;
  return Array.isArray(errors) ? errors.length : 0;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
