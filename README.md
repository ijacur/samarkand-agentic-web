# Samarkand Federated Agentic Web

A two-site federated web storefront & local courier network built for the **Open Agentic Web Challenge** using the official [`cognizant-ai-labs/agentic-web`](https://github.com/cognizant-ai-labs/agentic-web) `agentify-website` standard and unmodified [`nsdeploy`](https://github.com/cognizant-ai-lab/nsdeploy) browser runtime (`commit 53a787c`, Apache License 2.0).

- **Source Repository:** <https://github.com/ijacur/samarkand-agentic-web>

## Live Deployments (Two Separate Origins)

- **Site 1 — Registon Craft & Footwear (`boutique/`)**
  - Website: <https://samarkand-boutique.vercel.app>
  - Agent Network URL: <https://samarkand-boutique.vercel.app/samarkand_boutique>
  - Agent Manifest: <https://samarkand-boutique.vercel.app/agent-manifest.json>
  - Front Agent: `boutique_assistant` (`alibaba/qwen3.8-flash` default)
- **Site 2 — Samarkand Express Courier (`courier/`)**
  - Website: <https://samarkand-courier.vercel.app>
  - Agent Network URL: <https://samarkand-courier.vercel.app/samarkand_courier>
  - Agent Manifest: <https://samarkand-courier.vercel.app/agent-manifest.json>
  - Front Agent: `courier_assistant` (`alibaba/qwen3.8-flash` default)

## Architecture & Agentic Capabilities

Both sites work completely without AI via native accessible HTML forms and share a single JavaScript store & validation module per site (`App.page`) between manual buttons and assistant tools:

### 1. Registon Craft & Footwear (`boutique/`)
- **Actions (`website_*`, `local-only`):**
  - `get_store_state` (`read`): Live footwear/apparel/ceramics inventory, EU/letter sizes (`registon-boots` EU 42 intentionally stocked out), zones, bag contents & `version`, `today`, and page facts (including Courier partner link).
  - `check_item_quote` (`read`): Read-only quote for an item, size, quantity, and pickup vs courier delivery (`+$4.00` fragile crate fee when applicable).
  - `add_to_bag` (`write`): Adds validated item/size quantity to the bag without moving focus or resetting visitor inputs. Runs immediately when requested.
  - `set_bag_quantities` (`write`): Atomically replaces quantities across multiple lines (`0` removes). Runs immediately when requested.
  - `place_boutique_order` (`irreversible`): Checks full checkout rules read-only (`checkOrder`) including `expectedVersion` and `expectedTotalCents`, then opens `.assistant-review` confirmation dialog showing items, itemized totals, and distinct action buttons before recording an order and decrementing stock.
  - `look_up_order` (`read`): Exact trimmed match on order code + last name (seeded demo records: `RC-4812` / `Karimov`, `RC-7390` / `Azizova`), omitting email, phone, address, and notes.
- **What this site cannot do:** Process payments, accept promo/discount codes, modify or cancel an existing order once placed, hold backorders for out-of-stock sizes, or ship outside Samarkand zones.

### 2. Samarkand Express Courier (`courier/`)
- **Actions (`website_*`, `local-only`):**
  - `get_courier_state` (`read`): Delivery zones (`old-city`, `city-center`, `airport-rail`, `samarkand-suburbs`), base & per-kg rates (`> 2.0 kg` up to `30.0 kg`), service tiers (`standard`, `express`), 3-hour windows (`09:00-12:00`, `13:00-17:00`, `18:00-21:00`), live `today` & 14-day schedule, and page facts.
  - `quote_delivery` (`read`): Deterministic integer-cents calculation (`base + extraKg * perKg + express + weekend + fragile`) and remaining pickup slots (`MAX_SLOTS_PER_WINDOW = 4`).
  - `schedule_delivery` (`irreversible`): Locks `expectedFeeCents` from same-turn `quote_delivery`, validates contact/street details, and opens a custom confirmation dialog before reserving the slot.
  - `look_up_shipment` (`read`): Exact tracking code + sender last name lookup (seeded demo records: `SM-2041` / `Tursunov`, `SM-6198` / `Nazarova`, cancelled `SM-9004` / `Alimov`) calculating same-day `$5.00` cancellation fee dynamically.
  - `cancel_shipment` (`irreversible`): Enforces `expectedRefundCents` (rejecting stale amounts if `today` rolls past midnight onto pickup day) and opens a confirmation dialog.
- **What this site cannot do:** Process payments, apply promo codes, insure high-value parcels, edit an existing shipment, carry parcels over `30.0 kg`, deliver outside Samarkand zones, or sell retail boots, coats, or ceramics.

## Linked Sites, Consent & Bridge Security

- **Cross-Origin Discovery & Bridge:** Both origins serve `Access-Control-Allow-Origin: *` only on the six discovery files (`agent-manifest.json`, `<network>.network.json`, `links.json`, `agent-mcp.json`, `/.well-known/nsdeploy.json`, `/.well-known/nsdeploy-agent.json`), enforce `require-trusted-types-for 'script'; trusted-types agentify-website`, and omit `X-Frame-Options` / `frame-ancestors` on `/bridge/*`.
- **Consent Card:** Before contacting a partner site, the chat displays a focused consent card showing the partner label, host, and first 140 characters of the request. Choosing **Always allow** permits any partner on that host for the remainder of the current page load until reload. Requests omit visitor PII (names, emails, phones, addresses, booking codes); the visitor reviews the preview on the card.
- **Partner Execution & Cost:** Partner networks run inside the visitor's own browser on the visitor's configured AI provider key and model (within the calling site's step limit). Because a partner may call shared bridge reads and return a reply, actual token usage is higher than the request preview shown on the card.
- **Shared Bridge Actions:**
  - `boutique/bridge/bridge-actions.js` exposes public read actions `get_store_state` and `check_item_quote` (`callerOrigins: ["*"]`) without bag or order records.
  - `courier/bridge/bridge-actions.js` exposes public reads `get_courier_state` and `quote_delivery` (`callerOrigins: ["*"]`), plus the partner-restricted window action `schedule_courier_from_partner` (`effect: "irreversible"`, `availability: "bridge"`, `confirmsInWindow: true`, `callerOrigins: ["https://samarkand-boutique.vercel.app"]`).
  - When triggered from Boutique, `schedule_courier_from_partner` opens a popup window hosted directly on Samarkand Express Courier where the visitor enters sender/recipient names, phone, and addresses privately and clicks **Schedule courier pickup** or **Don't dispatch**. Only the shipment code, non-PII route/window summary, fee, and cancellation policy return to the Boutique chat.

## Privacy, BYOK AI Model Settings & Demo Behavior

- Visitors bring their own key (Connect with Otari, Connect with OpenRouter, OpenAI, Anthropic, Google AI Studio, or Groq). Keys are stored in the visitor's own browser storage for that origin and sent directly from the browser to the chosen provider (`connect-src` allowlisted in `vercel.json`). No server-side secrets exist.
- Orders and shipments stored during a visit live in browser session memory only (reloading resets to seeded synthetic records). Note that in the `agentify-website` browser runtime, `read` and `write` actions run automatically while `irreversible` actions always require explicit user confirmation.

## Local Testing & Verification

Because the browser runtime shares loopback key cookies by hostname (`localhost` vs `127.0.0.1`), local cross-origin verification uses two distinct hostnames:

```bash
# Point to a local clone of cognizant-ai-labs/agentic-web's skill folder
export AGENTIC_WEB_SKILL_DIR=/path/to/agentic-web/skills/agentify-website

# 1. Switch configs to local two-hostname origins and rebuild networks
node scripts/set_origins.mjs local

# 2. Serve Boutique on http://127.0.0.1:8080 and Courier on http://localhost:8081
node "$AGENTIC_WEB_SKILL_DIR/scripts/serve_site.mjs" boutique --host 127.0.0.1 --port 8080 --open-as 127.0.0.1
node "$AGENTIC_WEB_SKILL_DIR/scripts/serve_site.mjs" courier  --host 127.0.0.1 --port 8081 --open-as localhost

# 3. Verify cross-origin manifests, CORS, and action bridges symmetrically
node "$AGENTIC_WEB_SKILL_DIR/scripts/check_partner.mjs" http://localhost:8081/samarkand_courier --origin http://127.0.0.1:8080
node "$AGENTIC_WEB_SKILL_DIR/scripts/check_partner.mjs" http://127.0.0.1:8080/samarkand_boutique --origin http://localhost:8081

# 4. Run all 61 Node tests, build checks, secret/placeholder audit, and runtime diff check
node scripts/verify_all.mjs --require-toolkit
```

Switch back to the live HTTPS deployment origins before deploying to Vercel:

```bash
node scripts/set_origins.mjs production --boutique https://samarkand-boutique.vercel.app --courier https://samarkand-courier.vercel.app
node scripts/verify_all.mjs --require-toolkit
```

## License

Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for third-party attribution.
