/** Real transactions on QDay Aevum testnet, from the production tour (subscription #4) and the MCP agent run. */
export const TX = {
  subscribe: "0x4b6260e9d70cfc671665644bd2faedd86cec8e550ba220ea31d0e4aaaecea108",
  renew: "0x6eb5509168f926ff3db73cec22d3e74c466b7dfb2c405e364b4542a400f9dd36",
  failed: "0x1f9e65740a0559c2c8257f2dc4091a6ca780fa57207f30f08b0516b33d1db0dc",
  recovered: "0xa85a76f3be24e8fabe12de795422e88d67770070bdf42a84a48c1348cc24c511",
  cancel: "0x190c24a61c95e73b7feeedee8a1ff5d32831f3470565ee0839f1f8995095df20",
  refused: "0xbbf443420b02e736f97a1409825cbe1e8158d1158ed1f784ac058ebb61852276",
  firstAuto: "0x19fd119fa460b3a54663629ad0f70918239caf291ef855db8a209e5930ec7d45",
  agentCreate: "0xf2b5adaa322d684c637558697243b1f190a0e57ea133efa10ce2c90a9eeb5093",
  agentFund: "0x1279c2a483e295e3288a9eff258ae753d1362d06ce3010bd6983e6b3177fb86a",
  agentSub: "0x65b8093f4212cf965c36eabd0516a4a795f0c6b3ce8ee3190bc3eff6d2f75f9e",
  agentCancel: "0x2bd5d93be43179683ee6ff9bd44d13938ce9673585e60af2dfb6f00fa7b4a060",
} as const;

export const ADDR = {
  renew: "0xB7BC366740ebF417c677160Ca6d5B83835FC23Da",
  factory: "0x2a406E24394D011EaA95421575CE0fAB091E98Fa",
  token: "0x456569838f1d43009A91ebA4263147Afd7233483",
  merchant: "0xa0B792832d2edc5Ba2E2Aa169f21d6F388C17236",
  agent: "0xAB8Aa16aC17d3F669ee82c5292a3b7E9FB5Dcc4E",
  /** Runs the live tour and the 30-minute Quill Lite heartbeat, so its dashboard is always moving. */
  liveBusiness: "0xA25466B5b01C8398760f97047530922B4A1c9284",
} as const;

/** Why a naira card fails on renewal day, each from a 2026 source. */
export const DECLINES = [
  {
    short: "International limit reached",
    problem: "Foreign card spending capped at $20–$50 a month, and at zero on some banks",
    source: { label: "apoints.us, 2026", href: "https://apoints.us/blog/virtual-dollar-card-nigeria-subscriptions-netflix-spotify-chatgpt" },
    fix: "No card network and no FX cap",
    fixDetail: "You pay in the dollar stablecoins you already hold. The price is the price.",
  },
  {
    short: "International payments switched off",
    problem: "Online and international payments are off by default, and Verve cards are domestic only",
    source: { label: "daya.co, 2026", href: "https://daya.co/blog/how-to-pay-for-netflix-from-nigeria" },
    fix: "Nothing to switch on",
    fixDetail: "Any wallet with tUSD8 subscribes with two signatures. No gas, no bank app.",
  },
  {
    short: "Insufficient funds on renewal day",
    problem: "The balance is short on the renewal date, so the charge fails and the subscription stops",
    source: { label: "lint.finance, 2026", href: "https://www.lint.finance/blog/7066-how-to-pay-for-netflix-in-nigeria" },
    fix: "Warned first, kept on, retried",
    fixDetail: "Renew tells you before it renews if you're short, keeps access on through a grace window, retries, and recovers the moment you top up.",
  },
  {
    short: "$1 pre-authorisation failed",
    problem: "$1 pre-authorisation checks fail and card BINs from Nigerian issuers get blocked",
    source: { label: "apoints.us, 2026", href: "https://apoints.us/blog/virtual-dollar-card-nigeria-subscriptions-netflix-spotify-chatgpt" },
    fix: "No card number to block",
    fixDetail: "The business gets a signed mandate the chain checks. There is nothing to pre-authorise.",
  },
  {
    short: "Charged after cancelling",
    problem: "Cancelling means trusting the merchant to stop. Users report charges after they cancel",
    source: { label: "checkthat.ai, 2026", href: "https://checkthat.ai/brands/rocket-money/pricing" },
    fix: "Cancel is enforced by the contract",
    fixDetail: "One signature. From that block on, every charge is refused, and you can watch it refuse.",
  },
] as const;
