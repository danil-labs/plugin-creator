# Template: Service with Own Database (`runtime: "service"`)

Use this template for stateful plugins that own their own database and HTTPS API (`publisher.tier: "verified"`).

## Architecture rules

- **Publisher-owned database:** stateful third-party plugins host their own backend and database. Danil never shares internal databases with extensions.
- **Danil extension tokens (`auth.kind: "danil"`):** Danil's edge exchanges the caller's session/task identity for a short-lived ES256 JWT (`danil-extension+jwt`, `exp <= 60 s`) with `aud: "ext:<plugin-id>"`. Your service verifies the signature against Danil's JWKS, checks `aud === "ext:example.vendor.orders-hub"`, enforces `scopes`, and isolates all rows strictly by the `org` claim. If your server supports alternative auth methods (for example OAuth2 or an API key), `servers[].auth` also accepts a non-empty unique array of `auth[].id` values.
- **Trusted context bindings (`tools[].context_bindings`):** tools backed by `service` or `worker` servers may declare an optional, unique, lexicographically sorted list of paths from `context-paths.v1.json` (for example `["contact.id", "conversation.id"]`). Danil injects bound context values at runtime; never expose those fields in `input_schema`.
- **Events back to Danil:** declare normalized event types under `events[]` (`ai.danil.extensions.<name>.v<N>`) so Danil automations can subscribe to changes without the plugin running AI on its own.
- **No autonomous AI:** your backend must not call AI model providers on organization data outside Danil's triggers.

## Validate locally

```bash
node ../../bin/plugin-creator.mjs validate extension.json --strict
```
