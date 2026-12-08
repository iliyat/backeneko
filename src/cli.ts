#!/usr/bin/env bun
import { parseCliArgs, printHelp } from "./cli/args.ts";
import { runGenerate } from "./cli/generate.ts";
import { runServe } from "./cli/serve.ts";
import { logError, paint } from "./log.ts";

function fail(message: string): never {
  logError(message);
  process.exit(1);
}

const LOGO = [
  "   /\\_/\\",
  "  ( =.= ) ( (",
  "  /    \\  / /",
  " (_|__|_)/_/",
].join("\n");

function printLogo(): void {
  console.log(paint(process.stdout, "36", LOGO));
  console.log("");
}

async function main(): Promise<void> {
  printLogo();

  const options = parseCliArgs();

  if (options.command === "generate") {
    await runGenerate(options.generate, fail);
    return;
  }

  if (options.command === "help") {
    printHelp();
    return;
  }

  await runServe(options.serve, fail);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
