# Danil Plugin Creator

[![Validate](https://github.com/danil-labs/plugin-creator/actions/workflows/validate.yml/badge.svg)](https://github.com/danil-labs/plugin-creator/actions/workflows/validate.yml)
[![Manifest: v1](https://img.shields.io/badge/manifest-v1-informational.svg)](SPEC.md)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**The public toolkit for declaring and validating Danil plugins (`extension-manifest-v1`):** a byte-exact public mirror of the normative JSON Schema and validation rules, a zero-dependency `plugin-creator validate` CLI, five starter templates, a conformance corpus, a design guide, and a `create-plugin` skill.

> **Normative source:** `danil-labs/danil-contracts` (`platform/extension-manifest-v1`, `platform/base-danil-v1`, and `platform/connectors-v1/registry/context-paths.v1.json`) remains the single normative source of truth. This repository mirrors its schemas, contract validator, context-path registry, and conformance vectors verbatim, verified in CI by `scripts/check-schema-sync.mjs`.

## One manifest, four fixed faces (+ Connections)

In Danil, there are only **Core** (`ai.danil.core`) and **plugins**, and both are described with the same declarative `extension.json` manifest:

| Face | Who uses it | Manifest fields | Can be empty? |
|---|---|---|---|
| **Work** | Task agents (CLI / MCP / skills) | `servers[]`, `tools[]`, `skills[]`, `cli[]`, `clis[]`, `artifacts[]` | Yes |
| **Channel** | Channel agents (automated customer inbox) | `agent_connector` (mini-MCP subset) | Dormant when the org has no channel agent |
| **UI** | People (Desk, Web, Mobile) | `ui.screens[]` (Level 1 iframe) and `ui.chat[]` (Level 2 `ui://` components) | Yes |
| **Auth** | Everyone | `auth[]` (`danil`, `oauth2`, `secret`, `platform_account` (`first_party` only), or `none`) | No (at least one entry, e.g. `none`) |
| **Connections** *(optional)* | Organization admins | `connections[]` (external accounts, channels, sites) | Yes |

## Key invariants enforced by the validator

- **No secrets in manifests:** literal keys and `{{...}}` / `${...}` template placeholders are rejected (`secret_template_forbidden`). Credentials stay in Danil Credentials and are injected at egress or exchanged for short-lived tokens.
- **Declared hosts only:** every URL host used by `servers[]`, `tools[].http_template`, `artifacts[]`, `clis[]`, and `ui.screens[]` must be declared in `permissions.hosts` (HTTPS port 443, no IP literals, no `*.danil.ai` / `*.danil.app` for non-first-party plugins).
- **No autonomous AI execution:** plugins provide tools and events; Danil agents run AI. AI provider hosts, inference scopes (`credits.use`, `ai-provider`, `inference.*`), and `/v1/credits/inference` paths are rejected (`ai_execution_forbidden`).
- **Base Danil axes on every tool:** every tool declares at least `axes.effect` and `axes.purpose` (prefixed with `<plugin-id>:`). `runs_in` is always derived from `server.runtime` and rejected if declared.
- **Never bill per conversation:** `billing.meters[].unit` rejects `conversation` / `conversación`.

## Quick start

Requires **Node.js 20 or later** and **zero dependencies**.

1. **Pick a starter template** from [`templates/`](templates/README.md):

   ```bash
   node bin/plugin-creator.mjs templates
   ```

2. **Copy a template** into your plugin repository (for example `templates/http-template/extension.json`) and edit `id`, `slug`, `publisher`, `display`, `permissions.hosts`, and `tools`.

3. **Validate locally** against the exact same JSON Schema and contract rules that Danil CI runs:

   ```bash
   node bin/plugin-creator.mjs validate path/to/extension.json --strict
   node bin/plugin-creator.mjs validate path/to/extension.json --json
   ```

   Or install globally / link in a Node workspace to run `plugin-creator` directly:

   ```bash
   plugin-creator validate path/to/extension.json --strict
   ```

4. **Run the full conformance suite** (all mirrored `danil-contracts` vectors):

   ```bash
   node bin/plugin-creator.mjs conformance
   ```

Working with a coding agent? Give it the [`create-plugin`](skills/create-plugin/SKILL.md) skill so it designs the faces, writes `extension.json`, and validates in strict mode before stopping.

## Starter templates

| Template | Tier | Runtime | Auth | What it demonstrates |
|---|---|---|---|---|
| [`templates/http-template/`](templates/http-template/) | `organization` | `http_template` | `secret` | Private org REST API with header secret injection |
| [`templates/remote-mcp/`](templates/remote-mcp/) | `verified` | `remote_mcp` | `oauth2` | Remote MCP server with Connections face and `tools_sha256` pinning |
| [`templates/local-cli/`](templates/local-cli/) | `verified` | `local_stdio` | `oauth2`, `none` | Local CLI + content-addressed artifacts + local proxy host allowlist |
| [`templates/service-with-db/`](templates/service-with-db/) | `verified` | `service` | `danil` | Standalone HTTPS microservice with its own DB, `aud=ext:<plugin>`, and `events[]` |
| [`templates/full-ui/`](templates/full-ui/) | `verified` | `service` | `danil`, `oauth2` | All 5 faces: Level 1 `bridge` iframe screen, Level 2 `ui://` chat card, skills, connections |

## What is in this repository

```
SPEC.md                          normative specification mirror for extension-manifest-v1 & axes
GUIDE.md                         authoring guide: faces, axes, auth & proxy, hosts, publishing, local dev
bin/plugin-creator.mjs           CLI: validate, conformance, templates
schema/                          byte-exact JSON Schema mirror (extension-manifest-v1 + base-danil-v1)
schema/mirror-sync.json          SHA-256 lockfile pinned to danil-labs/danil-contracts
src/                             validator wrapper + mirrored normative contract.mjs & schema-subset.mjs
conformance/                     mirrored examples and vectors (manifests-v1.json, axes-v1.json)
templates/                       5 validated starter templates
skills/create-plugin/            Agent Skill that guides a coding agent through creating a plugin
scripts/check-schema-sync.mjs    verifies mirror alignment locally and against danil-contracts
scripts/run-conformance.mjs      runs conformance corpus + strict template checks
test/                            automated Node.js test suite (node --test)
AGENTS.md                        rules for working on this repository
CONTRIBUTING.md                  how to contribute and propose contract changes
CHANGELOG.md                     release history
```

## License

Licensed under the [Apache License, Version 2.0](LICENSE). See [`NOTICE`](NOTICE) for attribution notices.
