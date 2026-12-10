import type { InspectorAssets } from "./assets.ts";

export function renderInspectorHtml(assets: InspectorAssets, defaultQuery: string): string {
  const bootstrap = JSON.stringify({ defaultQuery })
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    "<title>backeneko mock backend</title>",
    "<script>",
    "  (function () {",
    "    try {",
    "      var saved = localStorage.getItem('backeneko-theme');",
    "      var theme = saved === 'light' || saved === 'dark'",
    "        ? saved",
    "        : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');",
    "      document.documentElement.dataset.theme = theme;",
    "    } catch (error) {",
    "      document.documentElement.dataset.theme = 'dark';",
    "    }",
    "  })();",
    "</script>",
    `<link rel="stylesheet" href="/__backeneko/inspector.css?v=${assets.hash}" />`,
    "</head>",
    "<body>",
    '<div id="app" class="app loading">loading inspector…</div>',
    "<noscript>backeneko web inspector needs JavaScript.</noscript>",
    `<script type="application/json" id="backeneko-bootstrap">${bootstrap}</script>`,
    `<script type="module" src="/__backeneko/inspector.js?v=${assets.hash}"></script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
