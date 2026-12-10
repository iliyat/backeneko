import { runtime } from "../runtime.ts";
import { warn } from "../log.ts";
import { loadInspectorAssets, type InspectorAssets } from "./assets.ts";
import { starterQuery } from "./default-query.ts";
import { handleInspectorEndpoint } from "./endpoints.ts";
import { renderInspectorHtml } from "./html.ts";
import type { InspectorContext } from "./types.ts";

const JS_PATH = "/__backeneko/inspector.js";
const CSS_PATH = "/__backeneko/inspector.css";

let assets: Promise<InspectorAssets | null> | null = null;
let failure: string | null = null;
let warned = false;

// Everything the web inspector serves lives under `/` and `/__backeneko/*`, so
// the request server only needs to delegate. A failed bundle answers 503 with
// the build error instead of taking the backend down.
export async function handleInspectorRequest(
  request: Request,
  url: URL,
  context: InspectorContext,
): Promise<Response | null> {
  if (url.pathname === "/" || url.pathname === "/index.html") {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();
    const loaded = await inspectorAssets();
    if (!loaded) return unavailableResponse(request.method === "HEAD");
    return new Response(
      request.method === "HEAD"
        ? null
        : renderInspectorHtml(loaded, starterQuery(runtime.schema)),
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      },
    );
  }

  if (url.pathname === JS_PATH || url.pathname === CSS_PATH) {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();
    return assetResponse(request, url.pathname);
  }

  const endpoint = await handleInspectorEndpoint(request, url, context);
  if (endpoint) return endpoint;

  if (url.pathname.startsWith("/__backeneko/")) {
    return new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }

  return null;
}

function inspectorAssets(): Promise<InspectorAssets | null> {
  assets ??= loadInspectorAssets().catch((error) => {
    failure = error instanceof Error ? error.message : String(error);
    if (!warned) {
      warned = true;
      warn(`web inspector unavailable: ${failure}`);
    }
    return null;
  });
  return assets;
}

function unavailableResponse(head: boolean): Response {
  const body = [
    "backeneko web inspector is unavailable.",
    "",
    failure ?? "unknown bundle error",
    "",
    "The GraphQL endpoint is still available at POST /graphql.",
    "",
  ].join("\n");
  return new Response(head ? null : body, {
    status: 503,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: "method not allowed" }), {
    status: 405,
    headers: { "content-type": "application/json; charset=utf-8", allow: "GET, HEAD" },
  });
}

async function assetResponse(request: Request, pathname: string): Promise<Response> {
  const loaded = await inspectorAssets();
  if (!loaded) return unavailableResponse(request.method === "HEAD");

  const body = pathname === JS_PATH ? loaded.js : loaded.css;
  const headers = {
    "content-type":
      pathname === JS_PATH ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };
  return new Response(request.method === "HEAD" ? null : body, { headers });
}
