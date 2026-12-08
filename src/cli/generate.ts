import path from "node:path";
import { printGenerateHelp, type GenerateInvocation } from "./args.ts";
import { displayPath, log, warn } from "../log.ts";
import { clackPrompts, runInteractive } from "../prompts.ts";
import { isNamedTarget, parseSpecs, scaffold } from "../workspace/scaffold.ts";

export async function runGenerate(invocation: GenerateInvocation, fail: (message: string) => never): Promise<void> {
  if (invocation.help) {
    printGenerateHelp();
    return;
  }

  const dir = path.resolve(process.cwd(), invocation.dir);
  const { what, force } = invocation;
  const specs = what === null ? [] : parseSpecs(what, invocation.specs);
  const named = specs.filter(isNamedTarget);
  const explicit = what !== null && specs.length > 0 && named.length === specs.length;
  const interactive = !explicit && (what === null || specs.length === 0 || (specs.length === 1 && named.length === 0));

  if (interactive) {
    if (!process.stdin.isTTY) {
      fail(
        "interactive mode needs a terminal — pass the targets explicitly: " +
          "backeneko generate <override|intercept> <kind>/<name>...",
      );
    }
    await runInteractive({ dir, what, specs, force, prompts: clackPrompts });
    return;
  }

  if (!explicit) {
    fail(
      "ambiguous targets — pass only <kind>/<name> targets, or a single kind for interactive mode " +
        '(e.g. "backeneko generate override entities/User" or "backeneko generate override entities")',
    );
  }

  const result = await scaffold({ dir, what, targets: named, force });
  for (const file of result.created) log(`created ${displayPath(path.join(dir, file))}`);
  for (const file of result.skipped) {
    warn(`${displayPath(path.join(dir, file))} already exists, skipped (use --force to overwrite)`);
  }
}
