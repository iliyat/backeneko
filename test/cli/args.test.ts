import { describe, expect, test } from "bun:test";
import {
  DEFAULT_PORT,
  DEFAULT_PROXY_TIMEOUT_MS,
  DEFAULT_WORKSPACE_DIR,
  parseCliArgs,
} from "../../src/cli/args.ts";

describe("parseCliArgs", () => {
  test("shows help with no subcommand", () => {
    expect(parseCliArgs([])).toEqual({ command: "help" });
    expect(parseCliArgs(["-h"])).toEqual({ command: "help" });
    expect(parseCliArgs(["--help"])).toEqual({ command: "help" });
  });

  test("parses serve with defaults", () => {
    expect(parseCliArgs(["serve"])).toEqual({
      command: "serve",
      serve: {
        source: null,
        port: DEFAULT_PORT,
        dir: DEFAULT_WORKSPACE_DIR,
        validate: true,
        proxyTo: null,
        proxyTimeout: DEFAULT_PROXY_TIMEOUT_MS,
        help: false,
      },
    });
  });

  test("accepts the s alias for serve", () => {
    expect(parseCliArgs(["s", "--source=schemas", "--port=5000"])).toMatchObject({
      command: "serve",
      serve: { source: "schemas", port: 5000 },
    });
  });

  test("parses every supported serve option", () => {
    expect(
      parseCliArgs([
        "serve",
        "--source=schemas",
        "--port=5000",
        "--dir=workspace",
        "--no-validate",
        "--proxy-to=https://api.example.com/graphql",
        "--proxy-timeout=1500",
      ]),
    ).toEqual({
      command: "serve",
      serve: {
        source: "schemas",
        port: 5000,
        dir: "workspace",
        validate: false,
        proxyTo: "https://api.example.com/graphql",
        proxyTimeout: 1500,
        help: false,
      },
    });
  });

  test("accepts space-separated values for serve", () => {
    const options = parseCliArgs(["serve", "--source", "schemas", "--port", "5000"]);
    expect(options).toMatchObject({
      command: "serve",
      serve: { source: "schemas", port: 5000 },
    });
  });

  test("parses serve help without exiting", () => {
    expect(parseCliArgs(["serve", "-h"])).toMatchObject({
      command: "serve",
      serve: { help: true },
    });
  });

  test("rejects an invalid port", () => {
    expect(() => parseCliArgs(["serve", "--port=0"])).toThrow("invalid --port value: 0");
    expect(() => parseCliArgs(["serve", "--port=70000"])).toThrow("invalid --port value: 70000");
    expect(() => parseCliArgs(["serve", "--port=abc"])).toThrow("invalid --port value: abc");
  });

  test("rejects an invalid proxy timeout", () => {
    expect(() => parseCliArgs(["serve", "--proxy-timeout=0"])).toThrow(
      "invalid --proxy-timeout value: 0",
    );
  });

  test("rejects an invalid proxy target", () => {
    expect(() => parseCliArgs(["serve", "--proxy-to=not-a-url"])).toThrow(
      "invalid --proxy-to value: not-a-url",
    );
    expect(() => parseCliArgs(["serve", "--proxy-to=ftp://example.com"])).toThrow(
      "--proxy-to must be an http(s) URL: ftp://example.com",
    );
  });

  test("rejects unknown serve options", () => {
    expect(() => parseCliArgs(["serve", "--unknown"])).toThrow("unknown option '--unknown'");
  });

  test("rejects server options without the serve subcommand", () => {
    expect(() => parseCliArgs(["--source=x"])).toThrow("unknown option '--source=x'");
  });
});

describe("parseCliArgs: generate subcommand", () => {
  test("parses what, targets and its own options", () => {
    expect(
      parseCliArgs([
        "generate",
        "override",
        "entities/User",
        "queries/user",
        "--dir=workspace",
        "--force",
      ]),
    ).toEqual({
      command: "generate",
      generate: {
        what: "override",
        specs: ["entities/User", "queries/user"],
        dir: "workspace",
        force: true,
        help: false,
      },
    });
  });

  test("accepts the g alias and leaves missing parts to the interactive flow", () => {
    expect(parseCliArgs(["g"])).toMatchObject({ command: "generate", generate: { what: null, specs: [] } });
    expect(parseCliArgs(["g", "intercept"])).toMatchObject({
      command: "generate",
      generate: { what: "intercept", specs: [] },
    });
    expect(parseCliArgs(["g", "intercept", "queries"])).toMatchObject({
      command: "generate",
      generate: { what: "intercept", specs: ["queries"] },
    });
  });

  test("uses --dir on generate", () => {
    expect(parseCliArgs(["g", "override", "--dir=workspace"])).toMatchObject({
      command: "generate",
      generate: { dir: "workspace" },
    });
    expect(parseCliArgs(["g", "override"])).toMatchObject({
      command: "generate",
      generate: { dir: DEFAULT_WORKSPACE_DIR },
    });
  });

  test("parses the help flag of the subcommand", () => {
    expect(parseCliArgs(["g", "-h"])).toMatchObject({ command: "generate", generate: { help: true } });
    expect(parseCliArgs(["g", "--help"])).toMatchObject({ command: "generate", generate: { help: true } });
  });

  test("rejects a serving option next to the subcommand", () => {
    expect(() => parseCliArgs(["g", "override", "entities/User", "--source=schemas"])).toThrow(
      "unknown option '--source=schemas'",
    );
    expect(() => parseCliArgs(["g", "override", "--port=5000"])).toThrow("unknown option '--port=5000'");
  });

  test("rejects a first target that is neither override nor intercept", () => {
    expect(() => parseCliArgs(["g", "entities/User"])).toThrow(
      'expected "override" or "intercept", got "entities/User"',
    );
  });

  test("rejects an option neither command knows", () => {
    expect(() => parseCliArgs(["g", "override", "--bogus"])).toThrow("unknown option '--bogus'");
  });
});
