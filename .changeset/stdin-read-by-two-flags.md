---
"@meilisearch/cli": patch
---

Fix `--project-api-key -` with `--file -`: refuses both, since stdin holds one value. ([#111](https://github.com/meilisearch/cli/pull/111))
