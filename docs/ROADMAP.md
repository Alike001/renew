# Roadmap

Renew on testnet proves the core loop. It follows QDay's own [payment roadmap](https://github.com/qday-io/qday-wiki/blob/main/guide/handbook/roadmap/payment-roadmap/index.md): Subscriptions, Webhooks and Agent payments are Phase 1.5 pieces that Renew already runs on Aevum, so each step below moves Renew onto the official piece as QDay ships it (Phase 1.5 mainnet, Q1 2027). Next, in order of user impact:

1. **Top up from anywhere.** Bridging and local on-ramps (naira → USD8) straight into the wallet behind your subscriptions. The money calendar already knows when you'll be short, so it can suggest the exact amount and date.
2. **Mainnet USD8** with a paymaster instead of a hot relayer, and keys in a KMS.
3. **QDay smart-account session keys** for both subscriptions ("recurring pay via session-key limits per period") and agents (max per payment, allowlisted payees, expiry): the same limits Renew enforces today, expressed as Aevum-native session permissions.
4. **Post-quantum hybrid accounts.** Aevum's roadmap includes PQC signatures; mandates are plain EIP-712 structs, so an account that verifies hybrid signatures via ERC-1271 works with Renew unchanged.
5. **Business tools:** proration and plan upgrades (sign a new mandate, cancel the old one atomically), trials, coupons, usage-based add-ons, invoices and CSV export.
6. **More channels for notices:** WhatsApp and SMS for subscribers without Telegram.
7. **A pay-anywhere bridge, only with a licensed partner.** Paying merchants that don't take Renew (Netflix, ChatGPT) would need a card issuer; we would only add it through a licensed partner, as an option, never as the core, because a card partner can switch it off.
8. **Payment Gateway integration:** offer Renew as the "recurring" option next to one-time checkout in QDay's gateway.
9. An **audit** before any mainnet deployment.
