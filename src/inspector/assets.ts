import path from "node:path";

export interface InspectorAssets {
  js: string;
  css: string;
  hash: string;
}

let cache: Promise<InspectorAssets> | null = null;

// The browser UI is bundled on demand by Bun — there is no separate build step
// and no artifact on disk. The promise is shared by every request.
export function loadInspectorAssets(): Promise<InspectorAssets> {
  cache ??= buildInspectorAssets();
  return cache;
}

async function buildInspectorAssets(): Promise<InspectorAssets> {
  const entry = path.join(import.meta.dir, "app", "main.tsx");
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    minify: true,
    sourcemap: "none",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!result.success) {
    throw new Error(`inspector bundle failed:\n${result.logs.map((log) => String(log)).join("\n")}`);
  }

  let js: string | null = null;
  let css = "";
  for (const output of result.outputs) {
    if (output.path.endsWith(".js")) js = await output.text();
    else if (output.path.endsWith(".css")) css = await output.text();
  }
  if (js === null) throw new Error("inspector bundle produced no JavaScript");

  const hasher = new Bun.CryptoHasher("sha1");
  hasher.update(js);
  hasher.update(css);
  return { js, css, hash: hasher.digest("hex").slice(0, 12) };
}
