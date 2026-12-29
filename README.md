# Convoia Telnyx Control Center

Standalone **Next.js 16 (App Router) + TypeScript** operational control center that unifies **every Telnyx phone number, 10DLC campaign, outbound/inbound SMS record, voice call log, and messaging profile** across all Convoia products in one dashboard.

## Features

- **Overview Dashboard (`/dashboard`)**: Account balance, Total / Used / Available / Idle 30d+ numbers, 10DLC 49-slot capacity summary, outbound & inbound SMS volume, voice calls, trend charts, operational alerts, and per-product breakdown.
- **Pricing, Billing & Cost Flow (`/billing`)**: End-to-end Prepaid Wallet & Auto-Recharge flow, 12-month cached Telnyx financial ledger (`/v2/charges_summary` + `/v2/charges_breakdown` + synchronous MDR/CDR usage reports), proportional 10DLC product cost attribution, effective unit rate card, ADMIN-gated official PDF Invoice downloads, and an actionable Cost Optimizer (disable unused CNAM/Call Forwarding & release idle numbers).
- **Active Phone Numbers (`/phone-numbers`)**: Smart 3-tier status (`Used` / `Available` / `Idle 30d+`) + manual override, `Protected (Do Not Release)` lock, Campaign IDs, Messaging Profiles, Voice Forwarding, sent/received/call counts, last used timestamps & SMS previews, CSV export, **Search & Buy New Numbers**, and **Safe Number Release** with snapshot history.
- **Messaging Profiles (`/messaging-profiles`)**: Dedicated Telnyx v2 Messaging Profiles manager with KPI cards, create/edit webhook & failover URLs, enable/disable toggles, product mapping, CSV export, and linked phone numbers drawer (attach/unlink/inspect/mark).
- **10DLC Campaigns (`/campaigns`)**: Live Telnyx 10DLC campaigns & brands auto-sync + local business registration, visual 49-slot capacity bars (`Used` vs `Available`), assigned phone numbers drawer, and link/unlink controls.
- **SMS Analytics & Explorer (`/sms-analytics`)**: Multi-filter account-wide SMS explorer, carrier failure diagnostics, **Live Telnyx Message UUID Inspector**, and **Send Test SMS**.
- **Incoming SMS Logs (`/incoming-sms`)**: Dedicated inbound customer text replies view + real-time `/api/webhooks/telnyx` webhook delivery logs.
- **Voice & Call Logs (`/calls`)**: Inbound & outbound Voice CDRs (`sip-trunking` & `call-control`) + Call Forwarding directory.
- **Rules & Sync Settings (`/settings`)**: Configurable Product Auto-Classification rules, Quick & Full 30-day Deep Sync controls, and recent Admin Audit Logs snapshot.

## Quick Start

```bash
npm install
cp .env.example .env.local   # Set MONGODB_URI (/telnyx-portal), AUTH_SECRET, TELNYX_API_KEY
npm run seed:admin           # Seeds admin@convoia.com
npm run dev                  # Starts on http://localhost:3000
```

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```
