# Renew: security model

Renew moves real tokens on a schedule, so the design rule is that **the contract alone decides what can be taken**. Everything off chain (relayer, billing assistant, indexer, web app, MCP server) can only submit what someone signed, or read what happened.

## Trust boundaries

| Component | Can it take money? | If it is malicious or offline |
|---|---|---|
| `Renew` contract | Only within a signed mandate | n/a: it is the rule |
| Relayer (gasless) | No. It submits signed mandates, permits and cancels | Users call the contract directly; subscribers can always `cancel()` |
| Billing assistant | No. It calls `charge` / `chargeMany`, which anyone may call | Renewals pause; anyone can run `chargeMany`; nothing is back-charged |
| Indexer / API / web | No | Display is stale; the chain is the source of truth |
| Business (merchant) | Only what subscribers signed for its plan | It can pause a plan or end a subscription, never raise a price |
| AgentAccount agent key | Only inside the owner's policy | The owner revokes it with one signature |

## Invariants (enforced in `Renew.sol`) and the tests that check them

| Invariant | Tests |
|---|---|
| Never charges more than the signed price per period | `testFuzz_neverOvercharges`, `test_subscribe_rejectsTermsDifferentFromPlan` |
| At most one charge per period | `test_charge_renewsEachPeriodOnce`, `test_charge_notBeforeNextPeriod` |
| No back-charging: a period missed past its grace window is never charged | `test_charge_lapsedPeriodIsNeverBackCharged` |
| Stops after the agreed number of periods | `test_charge_stopsAfterMaxPeriods`, `test_subscribe_rejectsBadMaxPeriods` |
| Nothing is charged after cancel, by the subscriber or the business | `test_cancel_stopsChargesImmediately`, `test_endByMerchant`, `test_cancelBySig_gasless` |
| Only the subscriber (or their signature) can cancel | `test_cancel_onlySubscriber`, `test_cancelBySig_rejectsOtherSigner` |
| Revoking the allowance stops every renewal | `test_revokeAllViaPermitToZero_blocksRenewal` |
| One failing wallet never blocks a batch; the failure is on chain | `test_chargeMany_recordsFailureAndContinues`, `test_chargeMany_reportsMissingAllowance` |
| Signatures can't be replayed, forged or used after their deadline | `test_subscribe_rejectsReplay`, `test_subscribe_rejectsWrongSigner`, `test_subscribe_rejectsExpiredSignature` |
| A front-run permit can't grief a subscription | `test_subscribe_permitFrontRun_stillWorks` |
| Paused plans take no new subscribers | `test_setPlanActive_onlyMerchant_andBlocksNewSubscribers` |
| Fee is capped at 5% | `test_constructor_rejectsHighFee` |

## Agent accounts (`AgentAccount.sol`)

The agent never holds the funds. It holds a key that the account accepts only for signatures whose **decoded content** fits the owner's policy.

| Guarantee | Tests |
|---|---|
| Only approved businesses | `test_agent_refused_unapprovedMerchant` |
| Price, period, number of periods and subscription count limits | `test_agent_refused_priceAboveLimit`, `test_agent_refused_periodTooShort`, `test_agent_refused_tooManyPeriods`, `test_agent_refused_subscriptionLimit` |
| Permits only for Renew, and only up to the approval cap | `test_agent_refused_permitForOtherSpender`, `test_agent_refused_permitAboveLimit` |
| The signed payload must match the hash being approved (no swap) | `test_agent_refused_payloadSwap` |
| Expiry and revocation | `test_agent_refused_afterExpiry`, `test_agent_refused_afterRevoke`, `test_owner_revokesAgentBySig_gasless` |
| The agent can always cancel, even after expiry | `test_agent_canAlwaysCancel_evenAfterExpiry` |
| Only the owner controls the account; owner actions by signature can't be replayed; the agent can't use them | `test_onlyOwnerControls`, `test_owner_withdrawsBySig_andSigCannotBeReplayed`, `test_agent_cannotUseExecuteBySig` |
| The factory address commits to owner, policy and approved businesses | `test_factory_addressCommitsToPolicy` |

Fork tests against the real tUSD8 on Aevum: `test_fork_walletSubscribes_renews_cancels`, `test_fork_shortWallet_failsThenRecovers`, `test_fork_agentAccount_subscribesViaErc1271`.

## Other measures
- EIP-712 domains are bound to chain id and contract address; mandates use unordered random nonces; every signature has a deadline.
- Checks-effects-interactions plus `nonReentrant` on charging. A failed transfer rolls the period back and emits `ChargeFailed`.
- The permit is for `existing allowance + price × periods`, never unlimited. A zero permit revokes everything, gaslessly.
- Relayer: simulates every call before sending; only targets Renew, tUSD8 `permit` (spender fixed to Renew), the factory, and factory-made accounts; gasless funding only goes to factory-made accounts; per-IP rate limits.
- Webhooks: HMAC-SHA256 over `timestamp.body`, 5-minute tolerance, constant-time compare. API keys are stored as SHA-256 hashes; business sessions come from a signed message (ERC-1271 aware) and expire in 12 hours.
- The live tour's throwaway wallets hold at most 0.15 tUSD8 each; tours are capped per IP and globally.

## Known limitations (testnet)
- Relayer, billing and tour keys are hot wallets on Cloudflare, holding test tokens only. Mainnet would use a KMS and a paymaster.
- The contracts are not audited.
- Notices are best-effort and the chain is authoritative; the app always links to the transaction.
