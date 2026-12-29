# ADR 0027: Measure use of integration guides

Status: accepted. Date: 2026-12-29. Extends ADR 0016 and ADR 0024.

## Context

A copied example does not show whether anyone ran it. A search can exit successfully with no hits.

## Decision

Guide examples set MEILI_INTEGRATION for a single version or search command.
Accept only exact public IDs from the catalog. Ignore all other values and commands.
Add the ID to the existing command event. For a completed search, include one boolean for a nonempty result.
Keep all existing analytics controls. Never collect a query, index, document or browser identifier.

## Consequences

Reports can count the first matching search per CLI identity and guide.
Older releases ignore the variable. Removing the prefix still runs the command.
A public ID can be reused, so it cannot prove that the user visited the website.
