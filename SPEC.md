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
| `auth` | Non-empty array of `authMethod` | **Auth face** (at least one entry; use `kind: "none"` when unauthenticated) |
| `servers` | Array of `serverSpec` | Execution endpoints/runtimes (`servers[].auth` accepts a single `auth[].id` or a non-empty unique array of alternative `auth[].id` values) |
| `tools` | Array of `toolSpec` | Tool definitions projected to MCP, channel mini-MCP, CLI, and UI (`worker`/`service` tools may declare optional sorted, unique `context_bindings` from `context-paths.v1.json`, never in `input_schema`) |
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
| `skills` | Array of `{ path, title? }` | Agent Skills Markdown files bundled with the plugin |
| `clis` | Array of `{ name, artifact, hosts? }` | Local CLI executables exposed to task agents with declared proxy hosts |
| `artifacts` | Array of `{ id, version, targets }` | Content-addressed binary downloads (`https://` URL + 64-hex `sha256` per target triple) |
| `connections` | Array of `{ id, kind, title, auth?, providers? }` | **Connections face** (optional): accounts, channels, or sites admins can connect |
| `events` | Array of `{ type, description? }` | Normalized webhook events (`^ai\.danil\.extensions\.[a-z0-9_.-]+\.v[0-9]+$`) |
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
| `artifact_url_invalid` | Artifact target URL is not standard `https://` (port 443, no userinfo) |
| `cli_artifact_unknown` | `clis[].artifact` references an unknown `artifacts[].id` |
| `connection_auth_unknown` | `connections[].auth` references an unknown `auth[].id` |
| `server_id_duplicate` | Duplicate `servers[].id` |
| `server_auth_unknown` | `servers[].auth` references an unknown `auth[].id` |
| `server_auth_empty` | `servers[].auth` array is empty |
| `server_auth_duplicate` | `servers[].auth` array repeats an `auth[].id` |
| `server_artifact_unknown` | `servers[].artifact` references an unknown `artifacts[].id` |
| `organization_runtime_restricted` | `tier: "organization"` server uses a runtime outside `{http_template, remote_mcp}` |
| `remote_mcp_url_required` | `runtime: "remote_mcp"` server omits `remote_url` |
| `server_url_invalid` | `base_url` or `remote_url` is not standard HTTPS |
| `tool_name_duplicate` | Duplicate `tools[].name` |
| `tool_server_unknown` | `tools[].server` references an unknown `servers[].id` |
| `tool_auth_unknown` | `tools[].auth` references an unknown `auth[].id` |
| `tool_meter_unknown` | `tools[].meter` or `axes.cost` references an unknown `billing.meters[].id` |
| `tool_url_invalid` | `tools[].http_template.base_url` is not standard HTTPS |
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
| `axes_invalid_object`, `runs_in_forbidden_in_manifest`, `effect_invalid`, `purpose_invalid_format`, `purpose_prefix_mismatch`, `effect_class_mismatch`, `actor_invalid`, `data_invalid`, `data_at_invalid`, `governance_invalid`, `governance_below_minimum`, `cost_invalid`, `primitive_invalid`, `primitive_reserved_first_party`, `axes_unknown_key`, `runtime_unknown` | Base Danil axes validation errors (`base-danil-v1`) |
