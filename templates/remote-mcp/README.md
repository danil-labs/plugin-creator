# Template: `remote_mcp` (Remote MCP Server with OAuth2)

Use this template when a service already exposes a Model Context Protocol (MCP) server over HTTPS. Danil's Hub calls `remote_url` through `credentials` egress and pins `tools_sha256` at install time.

## Key behavior

- **OAuth2 + Connections face:** `auth[]` declares `kind: "oauth2"` and `connections[]` exposes the user-facing account connection flow managed by an organization admin.
- **Drift protection (`tools_sha256`):** when an admin installs the plugin, the Hub records a hash of the remote server's `tools/list`. If the remote MCP server later mutates tool schemas or descriptions unexpectedly, the installation moves to `needs_review` until an admin re-approves.
- **Money-moving remote tools (`servers[].payment_tools`):** `runtime: "remote_mcp"` servers may declare optional `payment_tools: [{ name, action }]` (requiring `"payment"` in `permissions.effects`). Listed tools resolve to `class: "payment"` with `governance: "approval"` in live mode; unlisted remote tools default to `write`, and any `tools/list` drift triggers `needs_review` so new tools are reclassified before exposure.
- **Organization-private option:** change `publisher.tier` to `"organization"` (and remove `plan_minimum` if desired) to run a private remote MCP server for your own organization only.

## Validate locally

```bash
node ../../bin/plugin-creator.mjs validate extension.json --strict
```
