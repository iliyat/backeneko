import { Command } from "commander";
import { SCAFFOLD_WHATS, type ScaffoldWhat } from "../workspace/scaffold.ts";

export interface GenerateInvocation {
  // null: not given, asked for interactively.
  what: ScaffoldWhat | null;
  // Raw `<kind>/<name>` or `<kind>` targets following `what`.
  specs: string[];
  dir: string;
  force: boolean;
  help: boolean;
}

export interface ServeInvocation {
  source: string | null;
  port: number;
  dir: string;
  validate: boolean;
  proxyTo: string | null;
  proxyTimeout: number;
  help: boolean;
}

export type CliOptions =
  | { command: "help" }
  | { command: "serve"; serve: ServeInvocation }
  | { command: "generate"; generate: GenerateInvocation };

export const DEFAULT_PORT = 4000;
export const DEFAULT_WORKSPACE_DIR = ".backeneko";
export const DEFAULT_PROXY_TIMEOUT_MS = 30_000;

interface RawServeOptions {
  source?: string;
  port: number;
  dir?: string;
  validate: boolean;
  proxyTo?: string;
  proxyTimeout: number;
  help?: boolean;
}

interface RawGenerateOptions {
  dir?: string;
  force?: boolean;
  help?: boolean;
}

interface RawGenerate {
  targets: string[];
  options: RawGenerateOptions;
}

function createServeCommand(): Command {
  return new Command("serve")
    .alias("s")
    .description("Generate (with --source) and serve the mock GraphQL backend")
    .usage("[--source=<schema-directory>] [options]")
    .helpOption(false)
    .option(
      "--source <dir>",
      "Directory with .graphql/.gql schema files. Regenerates the workspace: " +
        "overwrites schema.graphql and everything under generated/, leaves override/ alone. " +
        "Omit to serve <dir> as-is.",
    )
    .option("--port <n>", "HTTP port", parsePort, DEFAULT_PORT)
    .option("--dir <dir>", `Workspace directory (default: ${DEFAULT_WORKSPACE_DIR})`)
    .option("--no-validate", "Skip validating queries against the schema (default: validate)")
    .option(
      "--proxy-to <url>",
      "Forward requests to an existing GraphQL backend. Root fields with an " +
        "override/queries|mutations file are answered locally, everything else is proxied.",
      parseProxyTarget,
    )
    .option(
      "--proxy-timeout <ms>",
      "Timeout for a proxied request",
      parseProxyTimeout,
      DEFAULT_PROXY_TIMEOUT_MS,
    )
    .option("-h, --help", "Show this help")
    .addHelpText(
      "after",
      `
Behavior:
  * with --source: schema.graphql and generated/ are rewritten on every start,
    including files whose type or field disappeared from the schema; a broken
    source logs an error and the last good workspace keeps serving
  * the source directory is watched — editing, adding or removing .graphql/.gql
    files regenerates the workspace and hot-reloads the schema and mocks
    (.git, node_modules and dist are ignored)
  * override/entities|queries|mutations|subscriptions/<name>.ts wins over
    generated/<same path>; regeneration never writes or removes overrides —
    create them with "backeneko generate"
  * without --source: an existing <dir> is served unchanged; if <dir> does not
    exist, --source is required
  * with --proxy-to: mixed operations are split — overridden root fields run
    locally, the rest is forwarded upstream, and the results are merged
  * mock files and schema hot-reload on change`,
    );
}

function createGenerateCommand(): Command {
  return new Command("generate")
    .alias("g")
    .description("Create override/ or intercept/ files from the workspace schema")
    .usage("[override|intercept] [kind/name...]")
    .argument("[targets...]", "override|intercept followed by <kind>/<name> targets")
    .helpOption(false)
    .option("-h, --help", "Show this help")
    .option("--dir <dir>", `Workspace directory (default: ${DEFAULT_WORKSPACE_DIR})`)
    .option("--force", "Overwrite a file that already exists")
    .addHelpText(
      "after",
      `
Targets:
  backeneko generate <override|intercept> <kind>/<name>...
    override kinds:   entities (entity), queries (query), mutations, subscriptions
    intercept kinds:  queries (query), mutations (mutation), operations (operation)
  A kind without a name, or no target at all, picks interactively.

Examples:
  backeneko generate override entities/User
  backeneko generate override queries/user mutations/createUser
  backeneko generate intercept queries/posts
  backeneko generate intercept operations/GetUser`,
    );
}

function createProgram(onServe?: (options: RawServeOptions) => void, onGenerate?: (raw: RawGenerate) => void): Command {
  const program = new Command()
    .name("backeneko")
    .description("backeneko — mock GraphQL backend generated from .graphql schema files")
    .usage("<command> [options]")
    .helpOption(false)
    .exitOverride()
    .configureOutput({ writeErr: () => {} })
    .showHelpAfterError(false)
    .option("-h, --help", "Show this help");

  const serve = createServeCommand();
  serve.copyInheritedSettings(program);
  serve.action((options: RawServeOptions) => {
    onServe?.(options);
  });
  program.addCommand(serve);

  const generate = createGenerateCommand();
  generate.copyInheritedSettings(program);
  generate.action((targets: string[], options: RawGenerateOptions) => {
    onGenerate?.({ targets, options });
  });
  program.addCommand(generate);

  return program;
}

export function parseCliArgs(argv: string[] = process.argv.slice(2)): CliOptions {
  if (argv.length === 0 || argv.every((arg) => arg === "-h" || arg === "--help")) {
    return { command: "help" };
  }

  const captured: { serve: RawServeOptions | null; generate: RawGenerate | null } = {
    serve: null,
    generate: null,
  };
  const program = createProgram(
    (options) => {
      captured.serve = options;
    },
    (raw) => {
      captured.generate = raw;
    },
  );
  const options = program.parse(argv, { from: "user" }).opts<{ help?: boolean }>();

  if (captured.generate !== null) {
    const { targets, options: generateOptions } = captured.generate;
    const [first, ...specs] = targets;
    let what: ScaffoldWhat | null = null;
    if (first !== undefined) {
      if (!SCAFFOLD_WHATS.includes(first as ScaffoldWhat)) {
        throw new Error(`expected "override" or "intercept", got "${first}"`);
      }
      what = first as ScaffoldWhat;
    }
    return {
      command: "generate",
      generate: {
        what,
        specs,
        dir: generateOptions.dir ?? DEFAULT_WORKSPACE_DIR,
        force: generateOptions.force ?? false,
        help: (generateOptions.help ?? false) || (options.help ?? false),
      },
    };
  }

  if (captured.serve !== null) {
    const serve = captured.serve;
    return {
      command: "serve",
      serve: {
        source: serve.source ?? null,
        port: serve.port,
        dir: serve.dir ?? DEFAULT_WORKSPACE_DIR,
        validate: serve.validate,
        proxyTo: serve.proxyTo ?? null,
        proxyTimeout: serve.proxyTimeout,
        help: (serve.help ?? false) || (options.help ?? false),
      },
    };
  }

  return { command: "help" };
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`invalid --port value: ${value}`);
  }
  return port;
}

function parseProxyTimeout(value: string): number {
  const timeout = Number(value);
  if (!Number.isInteger(timeout) || timeout < 1) {
    throw new Error(`invalid --proxy-timeout value: ${value}`);
  }
  return timeout;
}

function parseProxyTarget(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`invalid --proxy-to value: ${value}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`--proxy-to must be an http(s) URL: ${value}`);
  }
  return url.toString();
}

export function printHelp(): void {
  createProgram().outputHelp();
}

export function printServeHelp(): void {
  const serve = createProgram().commands.find((command) => command.name() === "serve");
  if (serve) serve.outputHelp();
}

export function printGenerateHelp(): void {
  const generate = createProgram().commands.find((command) => command.name() === "generate");
  if (generate) generate.outputHelp();
}
