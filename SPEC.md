# Danil Extension Manifest v1 — Specification

This document describes `extension-manifest-v1` and `base-danil-v1` (axes v1), mirrored verbatim from the normative contract in `danil-labs/danil-contracts` (`platform/extension-manifest-v1`, `platform/base-danil-v1`, and `platform/connectors-v1/registry/context-paths.v1.json`).

If any prose in this file disagrees with the mirrored JSON Schemas or `src/platform/*/contract.mjs`, the schemas and `contract.mjs` (synced from `danil-contracts`) win.

## 1. Versioning and compatibility

- `manifest_version` **MUST** be integer `1` or a string matching `^1\.[0-9]+$` (for example `"1.0"`, `"1.2"`).
- Consumers reading v1 **MUST** reject any other major version (`manifest_version_unsupported`).
- Within `1.x`, root object evolution is strictly additive:
  - **Consumer mode (`--lenient`):** ignores unknown root fields so newer `1.x` manifests stay readable.
  - **Producer / authoring mode (`--strict`, default in `plugin-creator validate`):** rejects unknown fields at every object level so typos and uncontracted keys fail before publishing.
- `base.axes_version` **MUST** be `1`.

## 2. Top-level fields

Required top-level fields:

| Field | Type / Rule | Purpose |
|---|---|---|
| `manifest_version` | `1` or `"1.<minor>"` | Manifest schema major/minor version |
| `id` | Reverse-DNS string (`^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$`, 3–96 chars) | Immutable plugin identifier. `ai.danil.*` is reserved for `publisher.tier = "first_party"` |
| `version` | SemVer (`major.minor.patch[-prerelease]`) | Immutable once published |
| `publisher` | `{ id, tier }` | `tier` ∈ `first_party \| verified \| organization` |
| `scope` | `horizontal \| vertical` | Presentation scope (`horizontal` cross-domain vs `vertical` business domain) |
| `display` | `{ name, summary, icon? }` | Localized text (`es` required, `en` optional, 1–240 chars each) |
| `base` | `{ axes_version: 1 }` | Base Danil axes contract version |
| `auth` | Non-empty array of `authMethod` | **Auth face** (at least one entry: `danil`, `oauth2`, `secret`, `platform_account` (`first_party` only, with `provider` + safe `account_header`, no `slots`, forbidden in `cli[]`), or `none`) |
| `servers` | Array of `serverSpec` | Execution endpoints/runtimes (`servers[].auth` accepts a single `auth[].id` or a non-empty unique array of alternative `auth[].id` values; `runtime: "remote_mcp"` servers may declare optional `payment_tools: [{ name, action }]` to classify money-moving remote tools as `payment` + `approval` in live mode) |
| `tools` | Array of `toolSpec` | Tool definitions projected to MCP, channel mini-MCP, CLI, and UI (`worker`/`service` tools may declare optional sorted, unique `context_bindings` from `context-paths.v1.json`, never in `input_schema`; `http_template` supports mutually exclusive fixed-template mode or, for `first_party`/`verified`, host-scoped generic API mode with `allowed_methods`, `path_prefix`, and optional `derive_class_from_method` + `payment_routes`; both `http_template` modes accept optional `body_encoding: "json" \| "form_urlencoded"`, forbidden on `GET`-only tools) |
| `agent_connector` | `{ tools[], descriptions?, constraints? }` | **Channel face**: mini-MCP subset for channel agents |
| `ui` | `{ screens[], chat[] }` | **UI face**: Level 1 iframe screens and Level 2 `ui://` chat components |
| `permissions` | `{ hosts[], danil_scopes[], data[], effects[] }` | Maximum permission ceiling requested by the plugin |

Optional top-level fields:

| Field | Type / Rule | Purpose |
|---|---|---|
| `slug` | `^[a-z][a-z0-9-]{1,31}$` | Short URL/MCP path slug (`mcp.danil.ai/<slug>`) |
| `removable` | boolean | Only `ai.danil.core` may declare `removable: false` |
| `default_installed` | boolean | Whether newly provisioned eligible orgs include it by default |
| `plan_minimum` | `free \| pro \| team \| enterprise` | First-party plugins other than `ai.danil.core` **MUST NOT** declare `free` |
| `license` | `{ spdx, source_url }` | Optional SPDX license identifier and HTTPS source URL for distributed user-space binaries |
| `skills` | Array of `{ path, title? }` | Agent Skills Markdown files bundled with the plugin |
| `cli` | Array of `cliFace` (`first_party` / `verified` only) | Generic local CLI face: pinned `npm` or SHA-256 `artifact` binaries with a local HTTP broker (`auth.kind` ∈ `{oauth2, secret}`, requiring mutually exclusive `broker.base_url_env`, `broker.base_url_flag`, or `broker.git_https: true`, plus optional declarative `broker.approval_policy`) or brokerless verified binaries (`auth.kind: "none"`) |
| `clis` | Array of `{ name, artifact, hosts? }` | Legacy local CLI executables exposed to task agents with declared proxy hosts |
| `artifacts` | Array of `{ id, version, targets }` | Content-addressed binary downloads (`https://` URL + 64-hex `sha256` per target triple) |
| `connections` | Array of `{ id, kind, title, auth?, providers? }` | **Connections face** (optional): accounts, channels, or sites admins can connect |
| `events` | Array of `{ type, description? }` | Versioned facts the plugin emits: `ai.danil.extensions.<slug>.*.v<n>`. `first_party` plugins may also list facts from a Danil core service |
| `notifications` | Array of `notificationSpec` (≤ 20) | Notices the plugin can put in the Danil notification center: which event opens each one, which events close it, bilingual text with closed variables, icon, `ui.screens[].id` to open, read permission, sound and grouping |
| `limitations` | Array of `limitationSpec` (≤ 16) | Optional, additive list of explicit capabilities the plugin cannot perform, shown on the plugin card: unique `id`, `reason: "provider" \| "decision"`, plain-text `summary` and `why` (`{ es, en? }`, ≤ 240 chars, `en` required for `first_party`/`verified`), and optional public HTTPS `doc_url` |
| `billing` | `{ meters[] }` | Usage meters (`{ id, unit }`); `unit` **MUST NOT** be `conversation` / `conversación` |
| `integrity` | `{ bundle_sha256, signatures[] }` | Bundle SHA-256 and detached ES256 JWS signatures (`publisher`, `danil-registry`) |

## 3. Runtimes (`servers[].runtime`)

| `runtime` | Where it executes | Derived `axes.runs_in` | Allowed for `tier: "organization"`? |
|---|---|---|---|
| `http_template` | Danil Hub generic HTTP executor via `credentials` egress | `third_party` | Yes |
| `remote_mcp` | Danil Hub → remote HTTPS MCP server via `credentials` egress | `third_party` | Yes |
| `service` | Publisher-hosted HTTPS backend (or Danil backend for `first_party`) | `danil_cloud` (`first_party`) or `third_party` | No |
| `worker` | Danil dispatch namespace worker | `danil_cloud` | No |
| `local_stdio` | Local child process launched by the engine from a pinned artifact | `local` | No |
| `danil_api` | First-party platform API behind the Danil edge | `danil_cloud` | No |

## 4. Base Danil Axes (`base-danil-v1`)

Every tool declares `axes`. In v1, **`effect`** and **`purpose`** are **REQUIRED**; all other axes are optional for progressive adoption, and **`runs_in` is FORBIDDEN in the manifest** (always derived by the validator from `server.runtime` and `publisher.tier`).

| Axis | Required in v1 | Values / Format | Rules |
|---|---|---|---|
| `effect` | Yes | `read \| write \| external_send \| payment \| destructive \| admin` | Must match `tool.class` for `read`, `payment`, and `destructive` (`effect_class_mismatch`) |
| `purpose` | Yes | `<plugin-id>:<action>` (≤ 160 chars) | Must start with `${manifest.id}:` (`purpose_prefix_mismatch`) |
| `actor` | Optional | Unique non-empty subset of `task_agent \| channel_agent \| person` | If present on a tool listed in `agent_connector.tools`, must include `channel_agent` |
| `data` | Optional | Unique non-empty subset of `contacts_personal \| org \| files \| none` | Every non-`none` value must be listed in `permissions.data` |
| `data_at` | Optional | `danil_cloud \| org_vm \| local \| third_party` | Where data persists |
| `governance` | Optional | `free \| notify \| approval` | `payment`, `destructive`, and `admin` require `approval` (`governance_below_minimum`) |
| `cost` | Optional | `none` or `meter:<meter-id>` | Referenced `<meter-id>` must exist in `billing.meters[]` |
| `primitive` | Optional | `tasks \| channels \| memory \| automations \| extensions \| org \| compute \| none` | Only `first_party` may declare a value other than `none` |
| `runs_in` | **Forbidden** | Derived (`danil_cloud \| org_vm \| local \| third_party`) | Rejected if present in manifest (`runs_in_forbidden_in_manifest`) |

## 5. Normative cross-field rules and stable diagnostic codes

The validator emits stable machine-readable error codes identical to `danil-contracts`:

| Code | Meaning |
|---|---|
| `schema_validation_failed` | Manifest failed JSON Schema validation (`extension-manifest.v1.schema.json`) |
| `manifest_invalid_object` | Root value is not a JSON object |
| `manifest_version_unsupported` | `manifest_version` is not `1` or `"1.<minor>"` |
| `secret_template_forbidden` | Manifest contains `{{...}}` or `${...}` syntax anywhere in keys or string values |
| `reserved_danil_id` | Non-`first_party` plugin declares an `ai.danil.*` id |
| `non_removable_only_core` | Non-core plugin declares `removable: false` |
| `free_plan_first_party_forbidden` | Non-core `first_party` plugin declares `plan_minimum: "free"` |
| `conversation_billing_unit_forbidden` | A billing meter uses `conversation` / `conversación` as its unit |
| `ip_host_forbidden` | Literal IPv4 or IPv6 host declared |
| `ai_execution_forbidden` | AI provider host, inference scope (`credits.use`, `ai-provider`, `inference.*`), or `/v1/credits/inference` path detected |
| `danil_host_reserved` | Non-`first_party` plugin declares a `*.danil.ai` or `*.danil.app` host |
| `host_not_in_permissions` | Host used in `servers`, `tools.http_template`, `artifacts`, `clis`, or `ui.screens` is missing from `permissions.hosts` |
| `auth_id_duplicate` | Duplicate `auth[].id` |
| `danil_auth_audience_mismatch` | Non-core `auth.kind = "danil"` does not set `audience: "ext:<manifest.id>"` |
| `auth_scope_not_in_permissions` | Scope in `auth[].scopes` is missing from `permissions.danil_scopes` |
| `platform_account_only_first_party` | `auth.kind = "platform_account"` declared by a non-`first_party` publisher |
| `platform_account_provider_required` | `auth.kind = "platform_account"` omits a non-empty `provider` |
| `platform_account_header_invalid` | `auth.kind = "platform_account"` omits or supplies an invalid HTTP `account_header` |
| `platform_account_header_forbidden` | `auth.kind = "platform_account"` uses a reserved/hop-by-hop `account_header` (such as `Authorization`, `Cookie`, `Host`) |
| `platform_account_slots_forbidden` | `auth.kind = "platform_account"` declares `slots` (platform credentials live exclusively in Danil Credentials) |
| `auth_account_header_only_platform_account` | `account_header` declared on an `auth[]` entry whose `kind` is not `platform_account` |
| `artifact_url_invalid` | Artifact target URL is not standard `https://` (port 443, no userinfo) |
| `cli_artifact_unknown` | `cli[].binaries[].artifact` or `clis[].artifact` references an unknown `artifacts[].id` |
| `cli_auth_kind_unsupported` | `cli[].auth` references an auth method whose `kind` is not `oauth2`, `secret`, or `none` (e.g. `platform_account` or `danil`) |
| `cli_broker_required` | `cli[]` with `auth.kind` ∈ `{oauth2, secret}` omits `broker` |
| `cli_broker_forbidden` | `cli[]` with `auth.kind = "none"` declares `broker` |
| `cli_base_url_conflict` | `cli[].broker` declares both `base_url_env` and `base_url_flag` |
| `cli_base_url_required` | `cli[].broker` omits both `base_url_env` and `base_url_flag` |
| `cli_base_url_flag_invalid` | `cli[].broker.base_url_flag` does not match `^--[a-z][a-z0-9_-]{0,61}$` |
| `cli_path_template_invalid` | `cli[].broker.approval_policy` route rule uses regex syntax or an invalid segment path template (only literal segments, `{param}` segments, and trailing `/**` in `require_approval`/`manual_only` are allowed) |
| `cli_approval_policy_invalid` | `cli[].broker.approval_policy` is not an object or contains invalid rule definitions (`detail_fields`, `action_id`, localized texts) |
| `cli_approval_policy_default_write_invalid` | `cli[].broker.approval_policy.default_write` is not `"require_approval"` (fail-closed default is mandatory) |
| `cli_approval_policy_private_delete_allow` | `tier: "organization"` declares `DELETE` inside `approval_policy.allow_writes` |
| `cli_approval_policy_private_wildcard_allow` | `tier: "organization"` declares a template without a literal segment or with a wildcard (`/{a}`, `/**`) inside `approval_policy.allow_writes` |
| `cli_approval_policy_private_reserved_allow` | `tier: "organization"` places a reserved sensitive resource (`secrets`, `keys`, `tokens`, `permissions`, `collaborators`, `members`, `roles`, `hooks`, `webhooks`, `billing`, `transfer`, `visibility`, `protection`, `rulesets`, `workflows`) in `approval_policy.allow_writes` |
| `cli_approval_policy_private_unbind_body_hash` | `tier: "organization"` sets `bind_body_hash: false` on a `require_approval` rule |
| `connection_auth_unknown` | `connections[].auth` references an unknown `auth[].id` |
| `server_id_duplicate` | Duplicate `servers[].id` |
| `server_auth_unknown` | `servers[].auth` references an unknown `auth[].id` |
| `server_auth_empty` | `servers[].auth` array is empty |
| `server_auth_duplicate` | `servers[].auth` array repeats an `auth[].id` |
| `server_artifact_unknown` | `servers[].artifact` references an unknown `artifacts[].id` |
| `organization_runtime_restricted` | `tier: "organization"` server uses a runtime outside `{http_template, remote_mcp}` |
| `remote_mcp_url_required` | `runtime: "remote_mcp"` server omits `remote_url` |
| `remote_mcp_payment_tools_only_remote_mcp` | `servers[].payment_tools` declared on a server whose `runtime` is not `remote_mcp` |
| `remote_mcp_payment_tools_invalid` | `servers[].payment_tools` is not a valid array (≤ 64 items) of `{ name, action }` entries |
| `remote_mcp_payment_tool_duplicate` | `servers[].payment_tools` repeats a tool `name` |
| `server_url_invalid` | `base_url` or `remote_url` is not standard HTTPS |
| `tool_name_duplicate` | Duplicate `tools[].name` |
| `tool_server_unknown` | `tools[].server` references an unknown `servers[].id` |
| `tool_auth_unknown` | `tools[].auth` references an unknown `auth[].id` |
| `tool_meter_unknown` | `tools[].meter` or `axes.cost` references an unknown `billing.meters[].id` |
| `tool_url_invalid` | `tools[].http_template.base_url` is not standard HTTPS |
| `organization_generic_http_api_forbidden` | `tier: "organization"` declares generic host-scoped `http_template` mode (`allowed_methods`/`path_prefix`) |
| `http_template_mode_conflict` | `tools[].http_template` mixes fixed-template fields (`method`/`path_template`) with generic API fields (`allowed_methods`/`path_prefix`/`derive_class_from_method`/`payment_routes`) |
| `http_template_mode_missing` | `tools[].http_template` declares neither fixed-template fields nor generic API fields |
| `http_template_allowed_methods_invalid` | Generic `http_template.allowed_methods` is empty, has duplicates, or contains an unsupported HTTP method |
| `http_template_path_prefix_invalid` | Generic `http_template.path_prefix` fails path-safety rules (must start with `/`, no `..`, `.`, `//`, `?`, `#`, `@`, `;`, `\`, `%3b`, `%25`, spaces, or control chars) |
| `http_template_derive_class_invalid` | `http_template.derive_class_from_method` is not a boolean |
| `http_template_derive_class_ceiling_mismatch` | `derive_class_from_method: true` with mutating `allowed_methods` declares `tool.class: "read"` |
| `http_template_payment_routes_requires_derive_class` | `http_template.payment_routes` declared without `derive_class_from_method: true` |
| `http_template_payment_routes_invalid` | `http_template.payment_routes` is invalid (> 64 entries, malformed entry, or invalid/unsafe `path_pattern` regex) |
| `http_template_payment_route_method_invalid` | `payment_routes[].method` is not in `{POST, PUT, PATCH, DELETE}` (e.g. `GET`) |
| `http_template_payment_route_method_not_allowed` | `payment_routes[].method` is not listed in `http_template.allowed_methods` |
| `http_template_payment_route_duplicate` | `http_template.payment_routes` repeats the same `method + path_pattern` entry |
| `http_template_payment_routes_requires_approval` | Tool with `http_template.payment_routes` does not declare `class: "payment"`, `axes.effect: "payment"`, and `axes.governance: "approval"` |
| `http_template_delete_requires_destructive_approval` | Generic `http_template` allows `DELETE` (without `payment_routes`) without `class: "destructive"`, `axes.effect: "destructive"`, and `axes.governance: "approval"` |
| `http_template_denied_path_prefix_invalid` | `http_template.denied_path_prefixes` contains an invalid prefix |
| `http_template_denied_path_pattern_invalid` | `http_template.denied_path_patterns` contains an invalid or unsafe RegExp pattern |
| `http_template_body_encoding_invalid` | `http_template.body_encoding` is outside `{json, form_urlencoded}` |
| `http_template_body_encoding_method_invalid` | `http_template.body_encoding: "form_urlencoded"` declared on a `GET`-only tool |
| `tool_context_bindings_invalid` | `tools[].context_bindings` is not an array of string paths |
| `tool_context_bindings_runtime_forbidden` | `tools[].context_bindings` declared on a server runtime other than `worker` or `service` |
| `tool_context_bindings_not_unique` | `tools[].context_bindings` contains duplicate paths |
| `tool_context_bindings_unsorted` | `tools[].context_bindings` is not sorted lexicographically |
| `tool_context_binding_unknown` | `tools[].context_bindings` includes a path absent from `context-paths.v1.json` |
| `tool_context_binding_class_forbidden` | `tools[].class` is not permitted for a path in `tools[].context_bindings` |
| `tool_context_binding_in_input_schema` | Bound context path (or `context` / underscored / `danil_*` variant) is exposed in `tools[].input_schema` |
| `tool_effect_not_in_permissions` | `tools[].axes.effect` is missing from `permissions.effects` |
| `tool_data_not_in_permissions` | Non-`none` value in `tools[].axes.data` is missing from `permissions.data` |
| `organization_iframe_forbidden` | `tier: "organization"` declares Level 1 `ui.screens[]` |
| `ui_screen_url_invalid` | `ui.screens[].entry` is not standard HTTPS |
| `ui_tool_unknown` | `ui.screens[].tools` or `ui.chat[].for_tools` references an unknown tool |
| `agent_connector_unknown_tool` | `agent_connector.tools` references an unknown tool |
| `agent_connector_actor_mismatch` | Tool in `agent_connector.tools` declares `axes.actor` without `channel_agent` |
| `agent_connector_destructive_forbidden` | `class: "destructive"` tool in `agent_connector.tools` is not listed in `constraints.reviewed_destructive_tools` |
| `agent_connector_payment_class_mismatch` | Payment tool in `agent_connector.tools` does not pair `class: "payment"` with `axes.effect: "payment"` |
| `notification_invalid`, `notification_duplicate_key` | A notice is not an object, or repeats a `key` |
| `notification_event_undeclared` | A notice uses an event missing from `events[]` |
| `event_type_reserved` | A non-`first_party` plugin declares an event outside `ai.danil.extensions.*` |
| `notification_foreign_event` | A notice listens to another plugin's events; own events start with `ai.danil.extensions.<slug>.` |
| `notification_without_close`, `notification_never_closes` | A notice declares no closing event, or a closing event always reopens it |
| `notification_unknown_screen` | `screen` is not an id in `ui.screens[]` |
| `notification_permission_required`, `notification_permission_undeclared` | A `first_party` notice omits `permission`, or `permission` is missing from `permissions.danil_scopes` |
| `notification_subject_reserved` | A non-`first_party` notice uses `subject.type: "conversation"` |
| `notification_name_source_invalid` | `subject.name_from` is not an own `read` tool whose `axes.actor` includes `person` |
| `notification_text_invalid`, `notification_link_forbidden` | A text is empty, has hidden or direction-control characters, or contains a link |
| `notification_variable_forbidden`, `notification_variable_unused` | A text uses a variable that is not allowed there, or a declared variable appears in no text |
| `limitation_invalid`, `limitation_too_many` | `limitations` is not an array, has > 16 entries, contains a non-object, or declares an unknown key inside an entry |
| `limitation_id_invalid`, `limitation_duplicate_id` | `limitations[].id` fails `^[a-z][a-z0-9_-]{0,63}$` or repeats another entry's `id` |
| `limitation_reason_invalid` | `limitations[].reason` is not `"provider"` or `"decision"` |
| `limitation_text_invalid`, `limitation_link_forbidden` | `limitations[].summary` or `why` is missing a required locale (`es` always, `en` for `first_party`/`verified`), exceeds 240 chars, contains hidden/control/newline chars, or embeds a link |
| `limitation_doc_url_invalid` | `limitations[].doc_url` is not a clean public HTTPS URL (no whitespace, control chars, userinfo, non-standard port, query, or fragment) |
| `axes_invalid_object`, `runs_in_forbidden_in_manifest`, `effect_invalid`, `purpose_invalid_format`, `purpose_prefix_mismatch`, `effect_class_mismatch`, `actor_invalid`, `data_invalid`, `data_at_invalid`, `governance_invalid`, `governance_below_minimum`, `cost_invalid`, `primitive_invalid`, `primitive_reserved_first_party`, `axes_unknown_key`, `runtime_unknown` | Base Danil axes validation errors (`base-danil-v1`) |
