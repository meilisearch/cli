/** docs/contract/output.md against errors.ts: codes and exit codes, both ways. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLI_ERROR_CODES, CODE_HINTS, EXIT_CODES } from "../../src/lib/errors.js";
import { PROJECT_ROOT } from "../helpers/run-command.js";
import { codeSpans, readDoc, section, tableRows } from "./markdown.js";

const outputDoc = readDoc("docs/contract/output.md");
const errorsSection = section(outputDoc, "Errors");

describe("error codes", () => {
  it("cli_ codes of errors.ts are exactly the current list of output.md", () => {
    const documented = codeSpans(errorsSection).filter((span) => /^cli_[a-z_]+$/.test(span));
    expect(new Set(documented)).toEqual(new Set(Object.keys(CLI_ERROR_CODES)));
  });
});

describe("hints by code", () => {
  // A hint for a code that the API never returns would never show.
  it("every code of CODE_HINTS is a code of the Meilisearch OpenAPI document", () => {
    const spec = readFileSync(join(PROJECT_ROOT, "openapi", "meilisearch.json"), "utf8");
    const unknown = Object.keys(CODE_HINTS).filter((code) => !spec.includes(`"${code}"`));
    expect(unknown).toEqual([]);
  });
});

describe("exit codes", () => {
  const table = tableRows(section(outputDoc, "Exit codes")).map((row) => Number(row[0]));

  it("EXIT_CODES is exactly the table 0 to 7 and 130", () => {
    expect(table).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 130]);
    expect([...Object.values(EXIT_CODES)].sort((a, b) => a - b)).toEqual(table);
  });

  it("every code maps to the exit code its situation has in the table", () => {
    expect(CLI_ERROR_CODES).toEqual({
      cli_usage: 2,
      cli_config: 2,
      cli_auth_missing: 3,
      cli_auth_failed: 3,
      cli_timeout: 5,
      cli_network: 6,
      cli_task_failed: 7,
      cli_input_invalid: 2,
      cli_internal: 1,
    });
  });
});
