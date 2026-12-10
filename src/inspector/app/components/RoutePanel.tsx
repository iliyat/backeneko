import type { InspectorPlan, InspectorStatus } from "../../types.ts";
import { Badge, type BadgeTone } from "./Badge.tsx";

interface Props {
  plan: InspectorPlan | null;
  planError: string | null;
  status: InspectorStatus | null;
}

export function RoutePanel({ plan, planError, status }: Props) {
  if (planError) {
    return <p className="error">{planError}</p>;
  }
  if (!plan) {
    return <p className="muted">Type a query to preview its route.</p>;
  }

  const candidates = plan.interceptors.filter((interceptor) => interceptor.candidate);

  return (
    <>
      <div className="route-head">
        <Badge tone={routeTone(plan.mode)}>{plan.mode}</Badge>
        {plan.operation && (
          <span className="muted">
            {plan.operation.type} {plan.operation.name ?? "(anonymous)"}
          </span>
        )}
        {plan.operationMode !== "auto" && (
          <Badge tone="warn">operation mode: {plan.operationMode}</Badge>
        )}
        {plan.operationMode !== "auto" && !status?.proxy && <Badge>no proxy configured</Badge>}
      </div>

      {plan.error && <p className="error">{plan.error}</p>}

      {plan.errors.length > 0 && (
        <div className="plan-errors">
          {plan.errors.map((error, index) => (
            <p className="error" key={index}>
              {error.message}
              {error.locations?.[0] ? ` (${error.locations[0].line}:${error.locations[0].column})` : ""}
            </p>
          ))}
        </div>
      )}

      {plan.rootFields.length > 0 && (
        <div className="route-fields">
          {plan.rootFields.map((field) => {
            const local = plan.localFields.includes(field);
            const remote = plan.remoteFields.includes(field);
            const info = status?.roots
              .find((root) => root.typeName === plan.rootTypeName)
              ?.fields.find((candidate) => candidate.name === field);
            return (
              <div className="route-row" key={field}>
                <Badge tone={local ? "ok" : remote ? "warn" : "muted"}>
                  {local ? "local" : remote ? "remote" : "unused"}
                </Badge>
                <code className="route-field">{field}</code>
                {local && (
                  <span className="route-target">
                    {info?.override ? (info.overrideFile ?? "override") : "mock resolver"}
                  </span>
                )}
                {remote && <span className="route-target muted">upstream</span>}
              </div>
            );
          })}
        </div>
      )}

      {plan.overriddenFields.length > 0 && plan.mode === "proxy" && (
        <p className="note">
          Override{plan.overriddenFields.length === 1 ? "" : "s"}{" "}
          {plan.overriddenFields.join(", ")} bypassed by the operation mode.
        </p>
      )}

      <div className="route-interceptors">
        <h4 className="panel-subtitle">Interceptors</h4>
        {candidates.length === 0 ? (
          <p className="muted">No interceptor matches this operation.</p>
        ) : (
          <>
            {candidates.map((interceptor) => (
              <div className="interceptor-row" key={`${interceptor.scope}/${interceptor.name}`}>
                <code className="interceptor-name">
                  {interceptor.scope}/{interceptor.name}
                </code>
                {interceptor.hooks.map((hook) => (
                  <Badge key={hook} tone={hook === "match" ? "warn" : "info"}>
                    {hook}
                  </Badge>
                ))}
                {interceptor.mode && <Badge tone="warn">mode: {interceptor.mode}</Badge>}
              </div>
            ))}
            <p className="note">match() is not evaluated here; it runs when the request is executed.</p>
          </>
        )}
      </div>
    </>
  );
}

function routeTone(mode: InspectorPlan["mode"]): BadgeTone {
  if (mode === "local") return "ok";
  if (mode === "proxy") return "warn";
  if (mode === "split") return "info";
  return "bad";
}
