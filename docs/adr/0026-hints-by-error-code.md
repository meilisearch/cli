# ADR 0026: A hint for each API error code, before the hint of the HTTP status

Status: accepted. Date: 2026-12-01.

## Context

`output.md` shows `index_not_found` with the hint "Run `meili index list` to see the available indexes.", but the CLI did not give it. An API error got a hint only from its HTTP status: a 401 or a 403 of Meilisearch said "Provide an API key with `--project-api-key <key>`", and a 401 of the Management API said "Run `meili auth login`". ADR 0025 then let a command add its own hint to a Management API error.

The usage events of the last 30 days show the errors that users hit most. `index_not_found` comes first, on seven commands, then `cli_network`, then `invalid_api_key`. None of them had a useful hint. The hint of `invalid_api_key`, a 403, asked for `--project-api-key`, but most users give their key in the config file with `--project <name>`.

Alternatives considered:

- **Hints in each command.** Every command that reads an index would catch `index_not_found`. This repeats one hint in many files, and `CLAUDE.md` says that a command does not catch an error to render it.
- **The hint of the status before the hint of the code.** A hint by code would then only help errors without a status hint, and `invalid_api_key` would keep a hint that does not fit the config file.

## Decision

- **A table of hints by API error code**, `CODE_HINTS` in `src/lib/errors.ts`, for both APIs. A code gets a hint when the next command does not depend on the command that failed: `index_not_found`, `task_not_found`, `batch_not_found`, `api_key_not_found`, `document_not_found`, `missing_master_key`, `invalid_api_key`.
- **One hint per error, the first of:** the hint of the command (ADR 0025), the hint of the code, the hint of the status.
- **`cli_network` on a Meilisearch project has a hint**: check that Meilisearch runs at the URL, with `meili config list`. The connection errors of the Management API and of the authorization server do not change.
- **A hint for a code that the API never returns is an error.** A contract test checks that each code of the table is in the Meilisearch OpenAPI document.
- **No hint when the API message already says it.** `invalid_task_statuses` lists the valid statuses, so it gets none.

## Consequences

- An agent or a human gets the next command for the most frequent API errors.
- A new hint for a code is one line in `CODE_HINTS`, without a change in the commands.
- The hint of a code has no value of the command: `document_not_found` says `--index <index>`, not the name of the index.
