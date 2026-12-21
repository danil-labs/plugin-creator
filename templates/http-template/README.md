# Template: `http_template` (Private Organization Plugin)

Use this template to wrap an existing HTTPS REST API as a private plugin for your organization (`publisher.tier: "organization"`). No custom backend hosting is needed: Danil's Hub executes the declared HTTP templates through `credentials` egress.

## Key constraints

- `publisher.tier: "organization"` only permits `runtime: "http_template"` and `runtime: "remote_mcp"`.
- Level-1 iframe screens (`ui.screens`) are forbidden for `tier: "organization"`. Declarative chat components (`ui.chat`) are allowed.
- Secrets never appear in `extension.json` (no API keys, no `{{SECRET}}` or `${SECRET}` placeholders). Declare named `slots` under `auth[]` with `kind: "secret"` and let the organization admin enter the key once in Danil Credentials; the egress layer injects the header on every outbound call.
- Every host in `servers[].base_url` and `tools[].http_template.base_url` must be listed in `permissions.hosts` (HTTPS on standard port 443, no IP literals, no `*.danil.ai` / `*.danil.app`, no AI provider hosts).
- **Fixed template vs. generic host-scoped API mode:** `tier: "organization"` plugins use fixed-template mode (`method` + `base_url` + `path_template`). Reviewed `verified` and `first_party` plugins may alternatively use generic API mode (`base_url` + `allowed_methods` + `path_prefix`), optionally setting `derive_class_from_method: true` and `payment_routes` (`[{ method, path_pattern, action? }]`, requiring `class: "payment"`, `axes.effect: "payment"`, `axes.governance: "approval"`, and `"payment"` in `permissions.effects`).

## Validate locally

```bash
node ../../bin/plugin-creator.mjs validate extension.json --strict
```
