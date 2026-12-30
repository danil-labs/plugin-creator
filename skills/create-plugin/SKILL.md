---
name: create-plugin
description: Guide to design, scaffold, and validate a Danil plugin (extension.json) end to end: choosing the publisher tier and runtime, designing the four fixed faces plus optional Connections, placing tools on Base Danil axes, configuring auth without secrets in the manifest, declaring hosts, and validating in strict mode with plugin-creator validate. Use when asked to create, review, or fix a Danil plugin manifest.
---

# create-plugin

Takes a Danil plugin from an idea to a strictly validated `extension.json` ready for local development, private organization installation, or verified third-party review.

Reference files live two folders up (`../..`) inside `danil-labs/plugin-creator`: `SPEC.md`, `GUIDE.md`, `templates/`, and `bin/plugin-creator.mjs`.

## Inputs

- What capability the plugin provides and who uses it (task agents, channel agents, people).
- Target publication tier: private to one organization (`organization`) or reviewed third-party (`verified`).
- Target execution model: `http_template`, `remote_mcp`, `local_stdio`, or `service`.

## Steps

1. **Confirm plugin vs. connection.** Follow `GUIDE.md` § 1: split a plugin only when it has independent value, data, or lifecycle; distinguish connections from plugins by role, not provider.
2. **Select the starter template** from `templates/`:
   - `http-template`: private org REST API (`tier: "organization"`, `auth.kind: "secret"`).
   - `remote-mcp`: existing HTTPS MCP server (`auth.kind: "oauth2"`, `connections[]`).
   - `local-cli`: local binary/CLI (`runtime: "local_stdio"`, `artifacts[]`, `clis[]` with proxy hosts).
   - `service-with-db`: standalone HTTPS service with its own tenant-isolated DB (`auth.kind: "danil"` with `aud: "ext:<id>"`, `events[]`).
   - `full-ui`: reviewed plugin with Level 1 `bridge` iframe screen, Level 2 `ui://` chat cards, skills, and connections.
3. **Design all four fixed faces (+ optional Connections):**
   - **Work:** `servers[]` (`servers[].auth` accepts one `auth[].id` or a non-empty unique array of alternatives; `runtime: "remote_mcp"` servers may declare `payment_tools: [{ name, action }]` for money-moving tools), `tools[]` (descriptions ≤ 160 chars, enums/formats in `input_schema`; optional sorted unique `context_bindings` from `context-paths.v1.json` on `worker`/`service` servers only, never in `input_schema`; `first_party`/`verified` `http_template` tools may also use generic host-scoped API mode with `allowed_methods`, `path_prefix`, and optional `derive_class_from_method: true` + `payment_routes`), optional `skills[]`, `cli[]` (`broker` requires mutually exclusive `base_url_env` or `base_url_flag` for `oauth2`/`secret`), `clis[]`, `artifacts[]`.
   - **Channel:** `agent_connector` strictly a subset of `tools[]`, with `end_user_fields_untrusted: true`, conservative `max_calls_per_run`, and no `destructive` tools unless explicitly reviewed.
   - **UI:** `ui.screens[]` (forbidden for `tier: "organization"`) and `ui.chat[]`.
   - **Notices (optional):** `notifications[]`, only when a person has to act. Each one needs an own event that opens it, one that closes it and a screen to open (`GUIDE.md` §2.6).
   - **Auth:** at least one entry in `auth[]` (`danil`, `oauth2`, `secret`, `platform_account` (`first_party` only, with `provider` + safe `account_header`, no `slots`, forbidden in `cli[]`), or `none`). Never embed keys or `{{...}}` / `${...}` placeholders.
   - **Connections (optional):** `connections[]` referencing an `auth[].id`.
4. **Place every tool on Base Danil axes:**
   - Required: `effect` (coherent with `class` and listed in `permissions.effects`) and `purpose` (`<manifest.id>:<action>`).
   - Progressive optional axes: `actor`, `data` (non-`none` listed in `permissions.data`), `data_at`, `governance` (`approval` required for `payment`/`destructive`/`admin`), `cost`, `primitive` (`none` for non-first-party).
   - Never declare `runs_in` (derived from `server.runtime`).
5. **Declare every host in `permissions.hosts`:**
   - Every host in `servers`, `tools.http_template`, `artifacts`, `clis`, and `ui.screens` must be listed in `permissions.hosts`.
   - Standard HTTPS only (port 443), no IP literals, no `*.danil.ai`/`*.danil.app` for non-first-party, no AI provider hosts or `/v1/credits/inference` paths.
6. **Validate in strict mode:**
   ```bash
   node bin/plugin-creator.mjs validate <path-to-extension.json> --strict
   ```
   Fix every schema and contract error until exit code is `0`.

## Done criteria

- `plugin-creator validate <path> --strict` exits `0` with zero errors.
- No secrets, secret templates, real customer data, or internal domains appear anywhere in the manifest or bundled files.
- Every host, scope, data category, and effect used by tools or faces is declared in `permissions`.
