import { Errors } from "@oclif/core";
import {
  MeilisearchApiError,
  MeilisearchRequestError,
  MeilisearchRequestTimeOutError,
} from "meilisearch";
import { afterEach, describe, expect, it } from "vitest";
import {
  apiExitCode,
  CLI_ERROR_CODES,
  EXIT_CODES,
  formatError,
  ManagementApiError,
  MeiliCliError,
  toRenderedError,
  unknownCommand,
} from "../../src/lib/errors.js";
import { setOutputMode } from "../../src/lib/output.js";
import { forbidden } from "../helpers/management-handlers.js";

describe("ManagementApiError", () => {
  it("passes the API's error body through, like a Meilisearch one, with no hint on a 403", () => {
    const rendered = toRenderedError(
      new ManagementApiError(403, forbidden, "https://m/api/v2/projects/343"),
    );
    expect(rendered.body).toEqual(forbidden);
    expect(rendered.exitCode).toBe(3);
  });

  it("hints a new login on a 401, or the variable when the token came from it", () => {
    const unauthorized = new ManagementApiError(401, forbidden, "https://m/api/v2/projects");
    expect(toRenderedError(unauthorized).body.hint).toBe("Run `meili auth login` to log in again.");
    expect(toRenderedError(unauthorized, [], true).body.hint).toContain(
      "Unset or replace `MEILI_MANAGEMENT_TOKEN`",
    );
  });

  it("calls an answer without an error body a network error, not the API speaking", () => {
    const rendered = toRenderedError(
      new ManagementApiError(502, "<html>bad gateway</html>", "https://m/api/v2/projects"),
    );
    expect(rendered.body).toEqual({
      code: "cli_network",
      type: "cli",
      message:
        "The server at https://m/api/v2/projects answered HTTP 502 without a Management API error body.",
    });
    expect(rendered.exitCode).toBe(6);
  });
});

const apiBody = {
  message: "Index `movies` not found.",
  code: "index_not_found",
  type: "invalid_request",
  link: "https://docs.meilisearch.com/errors#index_not_found",
};

function apiError(status: number, body = apiBody): MeilisearchApiError {
  return new MeilisearchApiError(new Response(null, { status }), body);
}

describe("MeiliCliError", () => {
  it("carries the default exit code of its code", () => {
    for (const [code, exitCode] of Object.entries(CLI_ERROR_CODES)) {
      const error = new MeiliCliError(code as keyof typeof CLI_ERROR_CODES, "message");
      expect(error.exitCode).toBe(exitCode);
      expect(error.toBody()).toEqual({ code, type: "cli", message: "message" });
    }
  });

  it("accepts an explicit exit code and a hint", () => {
    const error = new MeiliCliError("cli_config", "Index `x` not found.", {
      exitCode: EXIT_CODES.notFound,
      hint: "Run `meili index list`.",
    });
    expect(error.exitCode).toBe(4);
    expect(error.toBody().hint).toBe("Run `meili index list`.");
  });
});

describe("toRenderedError", () => {
  it("passes Meilisearch API errors through and maps the exit code from the status", () => {
    const notFound = toRenderedError(apiError(404));
    expect(notFound.body).toEqual({
      ...apiBody,
      hint: "Run `meili index list` to see the available indexes.",
    });
    expect(notFound.exitCode).toBe(4);

    expect(toRenderedError(apiError(403)).exitCode).toBe(3);

    expect(toRenderedError(apiError(401)).exitCode).toBe(3);
    expect(toRenderedError(apiError(500)).exitCode).toBe(1);
    expect(toRenderedError(apiError(400)).exitCode).toBe(1);
  });

  it("gives the hint of the code first, then the hint of the status", () => {
    const missingKey = { ...apiBody, code: "missing_authorization_header", message: "No key." };
    expect(toRenderedError(apiError(401, missingKey)).body.hint).toBe(
      "Provide an API key with `--project-api-key <key>`.",
    );
    const invalidKey = { ...apiBody, code: "invalid_api_key", message: "Invalid key." };
    expect(toRenderedError(apiError(403, invalidKey)).body.hint).toBe(
      "Give another key with `--project-api-key <key>`, or change the key of the project with `meili config update -p <name> --project-api-key <key>`.",
    );
    expect(toRenderedError(apiError(400, { ...apiBody, code: "bad_request" })).body.hint).toBe(
      undefined,
    );
  });

  it("gives the hint of the command before the hint of the code", () => {
    const error = new ManagementApiError(404, { ...apiBody, code: "index_not_found" }, "u");
    error.hint = "Run `meili trial start --name <name>`.";
    expect(toRenderedError(error).body.hint).toBe("Run `meili trial start --name <name>`.");
  });

  it("treats an HTTP error without a Meilisearch body as a connection problem", () => {
    const rendered = toRenderedError(new MeilisearchApiError(new Response(null, { status: 502 })));
    expect(rendered.body.code).toBe("cli_network");
    expect(rendered.body.message).toBe(
      "The server answered HTTP 502 without a Meilisearch error body.",
    );
    expect(rendered.exitCode).toBe(6);
  });

  it("maps a network failure to cli_network and exit 6", () => {
    const cause = new TypeError("fetch failed", {
      cause: new Error("connect ECONNREFUSED ::1:9999"),
    });
    const rendered = toRenderedError(
      new MeilisearchRequestError("http://localhost:9999/health", cause),
    );
    expect(rendered.body).toEqual({
      code: "cli_network",
      type: "cli",
      message: "Cannot connect to http://localhost:9999/health: connect ECONNREFUSED ::1:9999.",
      hint: "Check that Meilisearch runs at this URL. `meili config list` shows the URL of each project.",
    });
    expect(rendered.exitCode).toBe(6);
  });

  it("maps an HTTP timeout to cli_timeout and exit 5", () => {
    const rendered = toRenderedError(new MeilisearchRequestTimeOutError(1500, {}));
    expect(rendered.body.code).toBe("cli_timeout");
    expect(rendered.body.message).toBe("The HTTP request timed out after 1500 ms.");
    expect(rendered.exitCode).toBe(5);
  });

  it("strips the terminal colors oclif puts in its messages", () => {
    const rendered = toRenderedError(
      new Errors.CLIError(
        "The following errors occurred:\n  \u001b[2mMissing required flag project\u001b[22m",
      ),
    );
    expect(rendered.body.message).toBe(
      "The following errors occurred:\n  Missing required flag project",
    );
  });

  it("maps oclif usage errors to cli_usage and exit 2, without the help suffix", () => {
    const rendered = toRenderedError(
      new Errors.CLIError("Unexpected argument: extra\nSee more help with --help"),
    );
    expect(rendered.body.code).toBe("cli_usage");
    expect(rendered.body.message).toBe("Unexpected argument: extra");
    expect(rendered.body.hint).toContain("--help");
    expect(rendered.exitCode).toBe(2);
  });

  it("rewrites oclif's command-not-found message with spaces", () => {
    const rendered = toRenderedError(new Errors.CLIError("command index:lst not found"));
    expect(rendered.body.message).toBe("Command `index lst` not found.");
    expect(rendered.body.hint).toContain("--help");
    expect(rendered.exitCode).toBe(2);
  });

  it("suggests the closest command when the typo is small, and never asks", () => {
    const commandIds = ["health", "index list", "index add", "schema"];
    const hint = (message: string) =>
      toRenderedError(new Errors.CLIError(message), commandIds).body.hint;
    expect(hint("command index:lst not found")).toBe("Did you mean `meili index list`?");
    expect(hint("command frobnicate not found")).toContain("--help");
  });

  it("finds the command behind the old order, a plural or the verb of another CLI", () => {
    const commandIds = ["health", "index list", "index add", "schema"];
    const hint = (typed: string) =>
      toRenderedError(new Errors.CLIError(`command ${typed} not found`), commandIds).body.hint;
    expect(hint("get indexes")).toBe("Did you mean `meili index list`?");
    expect(hint("indexes list")).toBe("Did you mean `meili index list`?");
    expect(hint("index create")).toBe("Did you mean `meili index add`?");
    expect(hint("get health")).toBe("Did you mean `meili health`?");
  });

  it("reads an old `get` given --id as `view`", () => {
    const rendered = toRenderedError(
      new Errors.CLIError("command get indexes not found"),
      ["index list", "index view"],
      false,
      ["get", "indexes", "--id", "movies"],
    );
    expect(rendered.body.hint).toBe("Did you mean `meili index view`?");
  });

  it("says that a command takes no positional argument", () => {
    const rendered = toRenderedError(new Errors.CLIError("command index list movies not found"), [
      "index list",
    ]);
    expect(rendered.body.hint).toBe(
      "`meili index list` takes no positional argument: give each value with its flag. Run `meili index list --help` to see them.",
    );
  });

  it("gives the usage event of an unknown command the suggestion, never what was typed", () => {
    const commandIds = ["index list", "index view"];
    const unknown = (typed: string, argv: string[] = []) =>
      unknownCommand(new Errors.CLIError(`command ${typed} not found`), commandIds, argv);
    expect(unknown("index:list movies")).toEqual({
      reason: "positional",
      suggestion: "index list",
    });
    expect(unknown("get indexes", ["--id", "movies"])).toEqual({
      reason: "typo",
      suggestion: "index view",
    });
    expect(unknown("frobnicate")).toEqual({ reason: "none" });
    expect(unknownCommand(new Errors.CLIError("Unexpected argument: x"), commandIds, [])).toBe(
      undefined,
    );
  });

  it("keeps the exit code of an ExitError, which was rendered upstream", () => {
    expect(toRenderedError(new Errors.ExitError(7)).exitCode).toBe(7);
  });

  it("wraps anything else as cli_internal with exit 1", () => {
    const rendered = toRenderedError(new TypeError("boom"));
    expect(rendered.body.code).toBe("cli_internal");
    expect(rendered.body.message).toBe("Unexpected error: boom");
    expect(rendered.exitCode).toBe(1);
    expect(rendered.stack).toContain("TypeError: boom");

    expect(toRenderedError("a string").body.message).toBe("Unexpected error: a string");
  });
});

describe("formatError", () => {
  const rendered = toRenderedError(
    new MeiliCliError("cli_config", "No URL.", { hint: "Set `--project-url`." }),
  );

  afterEach(() => setOutputMode({ json: true, color: false }));

  it("prints one compact JSON document", () => {
    expect(formatError(rendered, { debug: false })).toBe(
      '{"error":{"code":"cli_config","type":"cli","message":"No URL.","hint":"Set `--project-url`."}}\n',
    );
  });

  it("prints text for a human: the message and its code, then the fix", () => {
    setOutputMode({ json: false, color: false }, true);
    expect(formatError(rendered, { debug: false })).toBe(
      "✗ No URL. (cli_config)\n  Set `--project-url`.\n",
    );
  });

  it("appends the stack only with debug", () => {
    expect(formatError(rendered, { debug: false })).not.toContain("MeiliCliError");
    expect(formatError(rendered, { debug: true })).toContain("at ");
  });
});

describe("code tables", () => {
  it("maps an API status to an exit code, the same way for both APIs", () => {
    expect(apiExitCode(401)).toBe(3);
    expect(apiExitCode(403)).toBe(3);
    expect(apiExitCode(404)).toBe(4);
    expect(apiExitCode(409)).toBe(1);
  });
});
