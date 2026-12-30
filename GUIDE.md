# Danil Plugin Design & Authoring Guide

This guide explains how to design, secure, validate, and publish a Danil plugin, and why every rule in [`SPEC.md`](SPEC.md) exists.

---

## 1. Core vs. Plugin — when to create a plugin

In Danil, everything falls into one of two categories:

- **Core (`ai.danil.core`):** identity and organization, workspaces and tasks, Danil Agents (the automation harness), extension registry, billing, governance, and compute. Core is also described by a manifest, and it is the only manifest that may declare `removable: false`.
- **Plugins:** everything else — whether built by Danil (`first_party`), a reviewed third party (`verified`), or privately by a single organization (`organization`).

**Split a capability into its own plugin only when it has independent value, data, or lifecycle.** Do not split tightly coupled workflows that share the same domain state (for example, campaigns belong inside a messaging plugin, not as a separate plugin).

**Plugin vs. Connection depends on role, not provider:**
- An email account connected as a customer support channel is a **connection** inside a messaging plugin.
- An email API used as a productivity tool by task agents is a **plugin**.

---

## 2. The four fixed faces (+ optional Connections)

Every plugin declares **four fixed faces** in `extension.json`, even when a face is empty or dormant, plus one optional fifth face:

### 2.1 Work face (`servers[]`, `tools[]`, `skills[]`, `cli[]`, `clis[]`, `artifacts[]`)

Everything used by task agents (and by people invoking tools directly):

- `servers[]` declares **how** tools execute (`http_template`, `remote_mcp`, `service`, `worker`, `local_stdio`, `danil_api`).
  - Each server's `auth` field accepts either a single `auth[].id` string or a non-empty unique array of alternative `auth[].id` values when a server supports multiple authentication methods (for example OAuth2, a platform account, or a restricted API key).
  - Servers with `runtime: "remote_mcp"` may declare optional `payment_tools: [{ name, action }]` to identify remote tools that move money. Listed tools resolve to `class: "payment"` with `governance: "approval"` in live mode (requiring `"payment"` in `permissions.effects`); unlisted remote tools default to `write`, and any change in remote `tools/list` triggers `409 remote_mcp_tools_drifted` / `needs_review` so new or renamed tools are reclassified before exposure.
- `tools[]` declares each tool's schema, operation class (`read`, `write`, `payment`, `destructive`), idempotency, short `description` (≤ 160 characters), optional `help` (≤ 4 KiB), and Base Danil `axes`.
  - Keep `description` crisp and push enum values and formats into `input_schema`. Short descriptions keep MCP `tools/list` payloads compact across all installed plugins.
  - Tools backed by `worker` or `service` servers may also declare optional `context_bindings`: a unique, lexicographically sorted array of paths from the mirrored `context-paths.v1.json` registry (for example `["contact.id", "conversation.id"]`) whose `allowed_classes` include `tool.class`. Bound context values are injected by the runtime and **must never** appear in `input_schema`.
  - Tools backed by `http_template` support two mutually exclusive modes: fixed-template mode (`method` + `base_url` + `path_template`) for all tiers, or host-scoped generic API mode (`base_url` + `allowed_methods` + `path_prefix`, reserved for `first_party` and `verified`). Generic API tools may set `derive_class_from_method: true` to classify each request at runtime (`GET` → `read`, paths matching `payment_routes` → `payment`, all other methods → `write`). Declaring `payment_routes` requires `derive_class_from_method: true`, `class: "payment"`, `axes.effect: "payment"`, `axes.governance: "approval"`, and `"payment"` in `permissions.effects`.
- `skills[]` bundles Markdown Agent Skills (`SKILL.md`) that teach task agents *how* to combine the plugin's tools well.
- `cli[]` (`first_party` and `verified` only), legacy `clis[]`, and `artifacts[]` ship local binaries and CLIs pinned by target triple + `sha256` or exact `npm` version.

### 2.2 Channel face (`agent_connector`)

The **mini-MCP** exposed to automated channel agents responding to end-user messages:

- `agent_connector.tools` **must be a subset** of `tools[]`. It can never expose tools not declared on the Work face.
- If a tool declares `axes.actor`, it must include `"channel_agent"` to appear in `agent_connector.tools`.
- `class: "destructive"` tools are rejected from `agent_connector` unless explicitly listed in `constraints.reviewed_destructive_tools`.
- Payment tools in `agent_connector.tools` must declare both `class: "payment"` and `axes.effect: "payment"` (`agent_connector_payment_class_mismatch`); amount and currency caps are enforced in Hub grant constraints, not in `agent_connector.constraints`.
- Always set `constraints.end_user_fields_untrusted: true` and a conservative `constraints.max_calls_per_run` (for example `4`–`6`) so prompt injection from customer messages cannot trigger runaway calls.
- When an organization has no active channel agent, this face stays dormant with zero runtime cost.

### 2.3 UI face (`ui.screens[]` and `ui.chat[]`)

Two UI levels with different trust boundaries:

1. **Level 1 — Full screens (`ui.screens[]`):**
   - Rendered inside an isolated iframe on the plugin's own HTTPS origin (`sandbox`, strict CSP).
   - **Allowed only for reviewed plugins (`first_party` and `verified`).** Rejected for `tier: "organization"` (`organization_iframe_forbidden`).
   - Prefer `auth_mode: "bridge"` (default): no token enters the iframe; tool invocations, theme, navigation, and errors flow over the host bridge.
   - Use `auth_mode: "valet"` only when the UI requires direct `fetch` or realtime sockets to its own backend: the host delivers a short-lived token (≤ 5 min) in memory via exact-origin `postMessage`, never in a URL or `localStorage`.
2. **Level 2 — Declarative chat components (`ui.chat[]`):**
   - `ui://` resources attached to specific tools via `for_tools`.
   - Available to **all tiers** (including `organization`).

### 2.4 Auth face (`auth[]`)

Declares how the plugin authenticates. Every manifest must include at least one entry in `auth[]` (use `{ "id": "none", "kind": "none" }` if unauthenticated). See [§ 4](#4-authentication-and-local-execution-with-proxy) for all five methods (`oauth2`, `secret`, `danil`, `platform_account`, and `none`) plus local proxy/broker execution.

### 2.5 Connections face (`connections[]`, optional)

Declares external accounts, channels, or sites that an **organization admin** can connect and disconnect from Settings › Extensions (for example an OAuth calendar account or a messaging channel provider). Each connection references an entry in `auth[]` when credentials are required.

### 2.6 Notices (`notifications[]`, optional)

A notice is an entry in the Danil notification center. The bell, the phone permission, quiet hours and personal preferences belong to Danil and are the same for every plugin; your plugin only **declares** which notices it can raise. Adding one never requires a change in Danil.

> **Availability:** the field is part of `extension-manifest-v1` and is validated today. The notification center itself is not published yet, so a declared notice has no visible effect until it is.

Declare a notice only when **a person has to do something**. News, tips, promotions and "done" messages do not belong here.

```json
{
  "events": [{ "type": "ai.danil.extensions.crm-studio.deal_approval.changed.v1" }],
  "notifications": [
    {
      "key": "deal_needs_approval",
      "opens_on": {
        "event": "ai.danil.extensions.crm-studio.deal_approval.changed.v1",
        "when": { "field": "state", "in": ["pending"] }
      },
      "closes_on": [{ "event": "ai.danil.extensions.crm-studio.deal_approval.changed.v1" }],
      "subject": {
        "type": "object",
        "fallback": { "es": "Una oportunidad", "en": "A deal" },
        "name_from": { "tool": "deal_get", "argument": "deal_id", "path": "name" }
      },
      "title": {
        "es": "{subject.name} espera tu aprobación",
        "en": "{subject.name} is waiting for your approval"
      },
      "icon": "badge-check",
      "screen": "pipeline",
      "sound": true,
      "group": { "title": { "es": "Esperan tu aprobación", "en": "Waiting for your approval" } }
    }
  ]
}
```

- **It always closes.** `closes_on` is required. An event that matches `opens_on` opens the notice; otherwise, one that matches `closes_on` closes it. In the example, any `state` other than `pending` closes it.
- **The event carries codes, never content.** Send the subject id, a state and, if useful, a reason code or a number. Never send names, messages, addresses or free text. Translate codes with `variables.<name>.labels`; an unknown code shows the notice without `body`.
- **Names are read by the viewer.** `{subject.name}` is resolved with the session of the person looking at the notice, through your own read tool (`name_from`, whose `axes.actor` must include `person`). If that fails, `fallback` is shown.
- **Closed variables only:** `{subject.name}`, `{workspace.name}` and declared `{var.<name>}`. `title` does not accept `{var.*}`, and `group.title` accepts only `{count}` and `{workspace.name}`. Links are rejected.
- **It opens your screen.** `screen` is one of your `ui.screens[].id`. Private plugins (`tier: "organization"`) use a screen drawn by Danil (`render: "declared"`), because they cannot ship an iframe.
- **Leave `permission` out unless your plugin is `first_party`.** It limits who sees the notice to people holding that Danil read scope, and `first_party` plugins must declare it. Danil does not grant a plugin's own scopes (such as `crm-studio:read`) to people today, so a notice that asks for one is shown to nobody. Without it, everyone with access to the workspace sees the notice.
- **Sound is the person's choice.** `sound: true` means it *may* sound; notices from plugins not published by Danil stay silent until the person allows them.
- **You can only speak for yourself.** A plugin listens to its own events (`ai.danil.extensions.<slug>.*`), only in organizations where it is installed, and within a limit per plugin and organization. Danil shows your plugin's name next to each notice.
- **Uninstalling cleans up.** Open notices close and their preferences disappear.

### 2.7 Plugin limitations (`limitations[]`) and `http_template.body_encoding`

- **`limitations[]` (optional, additive):** declare up to 16 plain-language limits shown on the plugin's Settings card so users know what the plugin cannot do before installing:
  - `id`: unique slug (`^[a-z][a-z0-9_-]{0,63}$`).
  - `reason`: `"provider"` (upstream service restriction) or `"decision"` (explicit scope or safety decision).
  - `summary` and `why`: plain text (`{ es, en? }`, ≤ 240 characters, no line breaks, hidden characters, or embedded links; `en` is required for `first_party` and `verified`).
  - `doc_url` (optional): clean public `https://` URL pointing to documentation that explains that exact limit (omit when no such page exists).
- **`http_template.body_encoding` (optional, additive):** defaults to `"json"`. Set `"form_urlencoded"` on `POST`/`PUT`/`PATCH`/`DELETE` tools (forbidden on `GET`-only tools) when the upstream API expects `application/x-www-form-urlencoded` UTF-8 bodies with bracket notation (`a[b]=v`, `a[0]=v`).

---

## 3. Base Danil axes (`axes_version: 1`)

Base Danil is a fixed coordinate system defined in `danil-contracts/platform/base-danil-v1`. Plugins never invent new axes; they place each tool at a point in the existing space so organization policies, audit reports, and evals apply uniformly to every plugin — present and future.

### Mandatory in v1: `effect` and `purpose`

Every tool **must** declare:

1. **`effect`** (closed enum): `read` | `write` | `external_send` | `payment` | `destructive` | `admin`.
   - Must stay coherent with `tool.class`: `read` ↔ `read`, `payment` ↔ `payment`, `destructive` ↔ `destructive`. (`write` class may pair with `write`, `external_send`, or `admin`.)
   - Every `effect` used by any tool must also appear in `permissions.effects`.
2. **`purpose`** (open label with mandatory prefix): `<plugin-id>:<action>`, ≤ 160 characters.
   - Example for `example.calendar.remote-sync`: `"example.calendar.remote-sync:meeting_create"`.
   - The validator enforces that `purpose` starts with `${manifest.id}:` (`purpose_prefix_mismatch`). A plugin can never spoof another plugin's purpose prefix.

### Progressive optional axes

Add these as soon as you know them — they power fine-grained governance policies without changing manifest structure:

- **`actor`:** subset of `["person", "task_agent", "channel_agent"]`.
- **`data`:** subset of `["contacts_personal", "org", "files", "none"]`. Every non-`none` value must also appear in `permissions.data`.
- **`data_at`:** where data resides (`danil_cloud` | `org_vm` | `local` | `third_party`).
- **`governance`:** minimum friction proposed by the plugin (`free` | `notify` | `approval`). Organization policies can tighten governance, never loosen it. Sensitive effects (`payment`, `destructive`, `admin`) require at least `approval`.
- **`cost`:** `"none"` or `"meter:<meter-id>"` referencing a meter in `billing.meters[]`.
- **`primitive`:** `"none"` for all third-party and organization plugins (`tasks`, `channels`, etc. are reserved for `first_party`).

### Never declare `runs_in`

`runs_in` (`danil_cloud` | `org_vm` | `local` | `third_party`) is **derived automatically** by the validator from `server.runtime` and `publisher.tier`. Declaring `runs_in` in `extension.json` is an error (`runs_in_forbidden_in_manifest`), because a plugin cannot self-report a safer execution location than its actual runtime.

---

## 4. Authentication and local execution with proxy

All credentials, governance, and audit live in Danil. Every authenticated call passes through Danil: in the cloud through the Hub and Danil Credentials; locally through Danil's local proxy.

### 4.1 `kind: "oauth2"`

Use for third-party APIs and remote MCP servers that authenticate with OAuth 2.0:

```json
{ "id": "calendar_oauth", "kind": "oauth2", "provider": "example-calendar" }
```

- Danil Credentials custodies the refresh token and handles token refresh.
- Outbound cloud calls (`http_template`, `remote_mcp`) exit through Credentials egress, which injects the active access token on the wire.
- Pair with a `connections[]` entry so organization admins can connect or reconnect accounts in one click.

### 4.2 `kind: "secret"`

Use for static third-party API keys or shared secrets (for example an internal ERP key):

```json
{
  "id": "erp_api_key",
  "kind": "secret",
  "slots": [
    { "name": "api_key", "inject": { "as": "header", "name": "X-Api-Key" } }
  ]
}
```

- Supported injection targets: `header`, `query`, and `bearer`.
- The secret is stored encrypted in Danil Credentials and injected only at egress to the declared host. Neither the manifest, nor the agent, nor the LLM ever sees the secret value.

### 4.3 `kind: "danil"`

Use for standalone plugin backends (`runtime: "service"` or `worker`) that trust Danil identity:

```json
{
  "id": "danil_ext",
  "kind": "danil",
  "audience": "ext:example.vendor.orders-hub",
  "scopes": ["orders-hub:read", "orders-hub:write"]
}
```

- The Danil edge exchanges the caller's session, task, or channel-run identity for a short-lived ES256 JWT (`danil-extension+jwt`, `exp <= 60 s`) scoped exclusively to `aud: "ext:<plugin-id>"`.
- Every scope listed in `auth[].scopes` must also be declared in `permissions.danil_scopes`.
- Your backend verifies the JWT signature using Danil's JWKS, verifies `aud === "ext:<your-plugin-id>"`, enforces `scopes`, and isolates tenant data by the `org` claim. Your backend never sees the user's primary login token.
- Core platform services reject `aud: ext:*` tokens, and a leaked token for plugin A is rejected by plugin B.

### 4.4 `kind: "platform_account"` (`first_party` only)

Use for Danil first-party integrations where Danil operates a platform credential in Danil Credentials and scopes each outbound request to an organization's connected account via a dedicated header (for example Stripe Connect):

```json
{
  "id": "stripe_connect",
  "kind": "platform_account",
  "provider": "stripe-connect",
  "account_header": "Stripe-Account"
}
```

- Reserved for `publisher.tier: "first_party"` (`platform_account_only_first_party`).
- Requires a non-empty `provider` and a valid non-reserved `account_header` (hop-by-hop and auth headers like `Authorization`, `Cookie`, and `Host` are rejected).
- `slots` is forbidden (`platform_account_slots_forbidden`): the platform key lives exclusively in Danil Credentials.
- Cannot be referenced by `cli[]` (`cli_auth_kind_unsupported`).

### 4.5 `kind: "none"`

Use for offline local tools or public unauthenticated endpoints.

### 4.6 Alternative auth methods on a server (`servers[].auth`)

When a server can authenticate with more than one method declared in `auth[]` (for example an OAuth2 app, a platform account, or a static restricted API key), set `servers[].auth` to a non-empty array of unique `auth[].id` strings:

```json
{
  "id": "pay",
  "runtime": "worker",
  "worker_name": "example-payments-worker",
  "auth": ["payments_oauth", "payments_api_key"]
}
```

Pair each entry with a `connections[]` item if organization admins can choose which credential to connect. A single string (`"auth": "payments_oauth"`) remains valid and backwards-compatible.

### 4.7 Local execution with proxy and CLI broker (`local_stdio`, `cli[]`, and `clis[]`)

When a plugin runs locally on a user's machine or workspace VM:

1. **No long-lived secrets on disk or in agent env vars.** The agent and CLI never receive static third-party keys or refresh tokens.
2. **Generic `cli[]` face (`first_party` and `verified`):**
   - For `auth.kind: "oauth2"` or `"secret"`, declare a local HTTP `broker` (`upstream_base_url`, `token_env`, plus **exactly one** mutually exclusive broker URL injector: `base_url_env` for CLIs that read an environment variable, or `base_url_flag` such as `"--api-base"` for CLIs that accept a `--<flag>` argument). Declaring both fails with `cli_base_url_conflict`; declaring neither fails with `cli_base_url_required`.
   - For `auth.kind: "none"`, omit `broker` (`cli_broker_forbidden`) and pin every binary to a SHA-256 `artifact` or an `npm` package with exact version and `sha512` `integrity`.
3. **Declared hosts on every CLI.** List every outbound hostname in `cli[].broker.upstream_base_url`, `clis[].hosts`, and `permissions.hosts`.
4. **Local proxy enforcement.** Outbound calls from local plugin CLIs route through Danil's local proxy/broker, which:
   - enforces the declared host allowlist and denied path rules,
   - obtains short-lived tokens from Danil Credentials (never exposing long-lived credentials to the CLI process), and
   - observes what was **performed** (tool, axes, status, latency — never arguments or payload content) for consolidated audit.
5. **Content-addressed artifacts.** Every binary in `artifacts[]` is fetched over HTTPS and verified against its pinned `sha256` before launch.

---

## 5. Forbidden: secrets in the manifest

**Never put a secret, token, password, or secret placeholder anywhere in `extension.json`.**

- The validator recursively inspects every key and every string value in the manifest and rejects any `{{...}}` or `${...}` pattern (`secret_template_forbidden`).
- Path parameters in `http_template.path_template` and body templates use single braces `{order_id}` for **tool input parameters**, never for credentials.
- Credentials are always declared structurally in `auth[]` and injected by Danil Credentials at egress or via short-lived token exchange.

---

## 6. Declared hosts (`permissions.hosts`)

Network egress is default-deny:

- Every host appearing in `servers[].base_url`, `servers[].remote_url`, `tools[].http_template.base_url`, `artifacts[].targets.*.url`, `clis[].hosts`, and `ui.screens[].entry` **must** also appear in `permissions.hosts` (`host_not_in_permissions`).
- Every URL must use standard **`https://`** on port 443 with no embedded username/password (`server_url_invalid`, `tool_url_invalid`, `artifact_url_invalid`, `ui_screen_url_invalid`).
- **No IP literals** (IPv4 or IPv6) are allowed (`ip_host_forbidden`).
- **`*.danil.ai` and `*.danil.app` are reserved** for `publisher.tier: "first_party"` (`danil_host_reserved`).
- **No AI model provider hosts** (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, `bedrock-runtime.*.amazonaws.com`, `*.openai.azure.com`, etc.) and no `/v1/credits/inference` paths or inference scopes (`ai_execution_forbidden`). Plugins provide tools and events; all AI execution starts inside Danil.

---

## 7. Private organization vs. verified publication

Only **organization admins** can install, remove, or connect plugins (task agents may only *propose* installations). Danil Free accounts do not install Danil plugins or connect channels; plugins live in **Pro, Team, and Enterprise** organizations.

| Dimension | Private organization (`tier: "organization"`) | Verified third-party (`tier: "verified"`) |
|---|---|---|
| Visibility | Private to the publishing organization only | Available to eligible organizations after Danil review |
| Allowed `runtime` | `http_template`, `remote_mcp` only | `http_template`, `remote_mcp`, `service`, `local_stdio`, `worker` |
| UI Level 1 (`ui.screens` iframe) | **Forbidden** (`organization_iframe_forbidden`) | Allowed (reviewed origin, `sandbox`, CSP) |
| UI Level 2 (`ui.chat` `ui://`) | Allowed | Allowed |
| Custom database / hosting | Not needed (wraps existing org APIs/MCPs) | Hosted and operated by the publisher (isolated per `org` claim) |
| Security review & signing | Validated against `extension-manifest-v1` + org admin consent | Publisher signature + human security review + `danil-registry` countersignature |
| Upgrade with new permissions | Admin review before activating | Moves installation to `needs_review`; previous version stays active until approved |
| Remote MCP drift (`tools_sha256`) | Pinned at install; tool-list drift triggers `needs_review` | Pinned at install; tool-list drift triggers `needs_review` |

Permissions are always computed by **intersection**, never union:

```
effective = manifest.permissions
          ∩ installation & connector_grants (admin consent)
          ∩ organization policy (can only tighten)
          ∩ task key closed origins
          ∩ turn mode
```

---

## 8. Local development mode (working from a local manifest)

Before publishing a plugin to your organization or submitting it for verified review, develop and iterate from a local `extension.json` in your repository:

1. **Scaffold from a template:**
   ```bash
   cp -r templates/http-template ./my-plugin
   ```
2. **Edit `my-plugin/extension.json`** (and any bundled `skills/`, `openapi.json`, or local server/CLI code).
3. **Run strict validation on every edit** (producer mode — catches schema errors, unknown keys, missing hosts, prefix mismatches, secret placeholders, and forbidden AI hosts):
   ```bash
   node bin/plugin-creator.mjs validate ./my-plugin --strict
   ```
4. **Emit JSON diagnostics in your repo's CI:**
   ```bash
   node bin/plugin-creator.mjs validate ./my-plugin/extension.json --strict --json
   ```
5. **Verify 1.x consumer compatibility** when testing additive forward-compatible fields:
   ```bash
   node bin/plugin-creator.mjs validate ./my-plugin/extension.json --lenient
   ```
6. **Verify your backend or local stdio server independently:**
   - For `http_template`: test each route against a staging API using test credentials outside `extension.json`.
   - For `remote_mcp`: verify `tools/list` matches every `remote_tool` declared in `extension.json` and returns stable schemas (unexpected changes later trigger `tools_sha256` drift review).
   - For `local_stdio`: run your command directly on stdio (`{artifact}/<bin>`) and verify it only contacts hosts declared in `clis[].hosts`.
   - For `service`: run your HTTPS backend locally behind a test tunnel or staging domain, verifying ES256 JWT `aud=ext:<plugin-id>`, `scopes`, and `org` tenant isolation.
7. **Publish:**
   - **Organization private:** register the validated `extension.json` in your organization's Extensions settings (admin action) and bind credentials in Danil Credentials.
   - **Verified third-party:** package your deterministic `.tar` bundle, compute `bundle_sha256`, sign with your publisher ES256 key, and submit for security review so the Danil registry countersigns it.

---

## 9. Why each rule exists

- **Why no `{{SECRET}}` in manifests?** Manifests are versioned in Git, reviewed in PRs, and signed as public or org-wide metadata. Separating secret *slots* from secret *values* makes credential leaks in manifests structurally impossible.
- **Why mandatory `purpose` prefix?** Without prefix enforcement, a malicious plugin could spoof audit logs under another plugin's namespace.
- **Why derive `runs_in` instead of declaring it?** Policies like "no channel agent may run local tools" must trust where code actually runs, not where a manifest claims it runs.
- **Why forbid `ui.screens` for `tier: "organization"`?** Full-screen iframes require origin review, CSP verification, and bridge review before rendering inside Danil surfaces. Level 2 declarative `ui.chat` components remain available without iframe review.
- **Why forbid AI provider hosts and inference scopes?** All AI execution in plugins and automations starts inside Danil so usage, data governance, and billing stay transparent and controlled by the organization.
- **Why forbid `conversation` as a billing unit?** Danil never charges per conversation; pricing and usage meters follow concrete, predictable resource units.
