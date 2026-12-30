# Template: Full UI Plugin (All 5 Faces)

Use this template for a reviewed application plugin (`publisher.tier: "verified"`) that populates all four fixed faces (**Work**, **Channel**, **UI**, **Auth**) plus the optional **Connections** face.

## Two UI levels

1. **Level 1 — Full screen (`ui.screens[]`):** renders inside an isolated iframe on the plugin's own origin with `sandbox` and strict CSP. Available only to `verified` and `first_party` plugins (rejected for `tier: "organization"`).
   - Default `auth_mode: "bridge"`: no token enters the iframe; tool calls, theme, navigation, and errors cross the postMessage bridge.
   - Optional `auth_mode: "valet"`: short-lived token (<= 5 min) delivered in memory via exact-origin `postMessage` when direct `fetch` or realtime streaming is required.
2. **Level 2 — Chat components (`ui.chat[]`):** declarative `ui://` components attached to specific tools (`for_tools`) and rendered inside chat conversations. Available to all tiers.

## Notices

`notifications[]` declares one notice, `deal_needs_approval`: it opens while a deal waits for approval and closes with any other state. The deal's name comes from `deal_get`, read with the viewer's own session. See [`GUIDE.md` §2.6](../../GUIDE.md).

## Validate locally

```bash
node ../../bin/plugin-creator.mjs validate extension.json --strict
```
