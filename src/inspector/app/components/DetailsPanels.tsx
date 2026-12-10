import type { InspectorPlan, InspectorStatus } from "../../types.ts";
import { Badge } from "./Badge.tsx";

export function OverridesPanel({ status }: { status: InspectorStatus | null }) {
  if (!status) return <p className="muted">Loading…</p>;

  const { roots, entities } = status.overrides;
  return (
    <>
      {roots.length === 0 && entities.length === 0 && (
        <p className="muted">No override files — everything comes from generated/.</p>
      )}

      {roots.length > 0 && (
        <div className="override-group">
          <h4 className="panel-subtitle">Root fields</h4>
          {roots.map((entry) => (
            <div className="override-row" key={`${entry.typeName}.${entry.field}`}>
              <code className="override-name">
                {entry.typeName}.{entry.field}
              </code>
              <span className="path">{entry.file}</span>
              {entry.stale && <Badge tone="bad">stale</Badge>}
              {status.schema.queryType === entry.typeName && <Badge tone="ok">local</Badge>}
            </div>
          ))}
        </div>
      )}

      {entities.length > 0 && (
        <div className="override-group">
          <h4 className="panel-subtitle">Entities</h4>
          {entities.map((entry) => (
            <div className="override-row" key={entry.name}>
              <code className="override-name">{entry.name}</code>
              <span className="path">{entry.file}</span>
              {entry.stale && <Badge tone="bad">stale</Badge>}
            </div>
          ))}
        </div>
      )}

      <p className="note">
        generated/: {status.generated.roots} root resolver(s), {status.generated.entities} entities.
      </p>
    </>
  );
}

export function InterceptorsPanel({
  status,
  plan,
}: {
  status: InspectorStatus | null;
  plan: InspectorPlan | null;
}) {
  if (!status) return <p className="muted">Loading…</p>;
  if (status.interceptors.length === 0) return <p className="muted">No files under intercept/.</p>;

  const candidates = new Set(
    (plan?.interceptors ?? [])
      .filter((interceptor) => interceptor.candidate)
      .map((interceptor) => interceptor.file),
  );

  return (
    <>
      {status.interceptors.map((interceptor) => {
        const candidate = candidates.has(interceptor.file);
        return (
          <div className={candidate ? "interceptor-row candidate" : "interceptor-row"} key={interceptor.file}>
            <code className="interceptor-name">
              {interceptor.scope}/{interceptor.name}
            </code>
            {interceptor.hooks.map((hook) => (
              <Badge key={hook} tone={hook === "match" ? "warn" : "info"}>
                {hook}
              </Badge>
            ))}
            {interceptor.mode && <Badge tone="warn">mode: {interceptor.mode}</Badge>}
            {candidate && <Badge tone="ok">candidate</Badge>}
            <span className="path">{interceptor.file}</span>
            {interceptor.unused && (
              <>
                <Badge tone="bad">unused</Badge>
                <span className="note">{interceptor.unused}</span>
              </>
            )}
          </div>
        );
      })}
      {status.interceptors.some((interceptor) => interceptor.hooks.includes("match")) && (
        <p className="note">match() is not evaluated in this preview.</p>
      )}
    </>
  );
}

export function ProxyPanel({ status }: { status: InspectorStatus | null }) {
  if (!status) return <p className="muted">Loading…</p>;

  return (
    <>
      {status.proxy ? (
        <>
          <InfoRow label="Target" value={status.proxy.target} />
          <InfoRow label="Timeout" value={`${status.proxy.timeoutMs} ms`} />
          <p className="note">
            Root fields with an override file are answered locally; everything else is forwarded
            upstream.
          </p>
        </>
      ) : (
        <p className="muted">No --proxy-to: every request is answered by the local mocks.</p>
      )}
      <InfoRow label="Workspace" value={status.workspace?.dir ?? "unknown"} />
      {status.workspace?.source && <InfoRow label="Source" value={status.workspace.source} />}
      <InfoRow label="Schema" value={`${status.schema.typeCount} type(s)`} />
      <InfoRow label="Validation" value={status.validate ? "on" : "off"} />
    </>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-row">
      <span className="info-label">{label}</span>
      <span className="info-value">{value}</span>
    </div>
  );
}
