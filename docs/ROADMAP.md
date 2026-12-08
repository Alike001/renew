# Roadmap

Renew on testnet proves the core loop. Next, in order of user impact:

1. **Top up from anywhere.** Bridging and local on-ramps (naira → USD8) straight into the wallet behind your subscriptions. The money calendar already knows when you'll be short, so it can suggest the exact amount and date.
2. **Mainnet USD8** with a paymaster instead of a hot relayer, and keys in a KMS.
3. **QDay smart-account session keys** as a second agent backend: the same policy model expressed as Aevum-native session permissions.
4. **Post-quantum hybrid accounts.** Aevum's roadmap includes PQC signatures; mandates are plain EIP-712 structs, so an account that verifies hybrid signatures via ERC-1271 works with Renew unchanged.
5. **Business tools:** proration and plan upgrades (sign a new mandate, cancel the old one atomically), trials, coupons, usage-based add-ons, invoices and CSV export.
6. **More channels for notices:** WhatsApp and SMS for subscribers without Telegram.
7. **Payment Gateway integration:** offer Renew as the "recurring" option next to one-time checkout in QDay's gateway.
8. An **audit** before any mainnet deployment.
