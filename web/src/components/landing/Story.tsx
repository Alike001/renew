"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { short, txUrl } from "@/lib/format";
import { ArrowIcon } from "@/components/Icons";
import { TX } from "./data";
import { Reaction, type Mood } from "./Reaction";

const MOODS: Mood[] = ["annoyed", "worried", "curious", "sure", "calm"];

/**
 * Why Renew exists, in five chapters. Chapter 1 is what happened to Ali, who built it; 2 is the virtual-card
 * shutdown of July 2022; 3 to 5 show what Renew does instead, drawn from its real screens and transactions on Aevum.
 */
const CHAPTERS: { id: string; title: string; text: ReactNode; visual: () => ReactNode }[] = [
  {
    id: "cards",
    title: "Three naira cards. Money on every one.",
    text: (
      <>
        <p>
          Ali builds software in Ogun State, Nigeria. He went to pay for a dollar subscription and tried his naira debit card. Declined. He tried another bank&apos;s card. Declined.
          A third. Declined.
        </p>
        <p>There was money on all of them. The cards just couldn&apos;t spend it in dollars.</p>
      </>
    ),
    visual: () => <Declined />,
  },
  {
    id: "rails",
    title: "The usual fix is a virtual dollar card. Those get switched off.",
    text: (
      <>
        <p>
          Banks cap foreign card spending, often at $20 to $50 a month and sometimes at zero. So people fund virtual dollar cards from apps. But every one of those
          cards rents a card partner abroad, and the partner can pull the plug.
        </p>
        <p>
          In July 2022 one partner did. Barter, Eversend, Busha, Payday and GetEquity cards stopped within days, and users were told to unlink every recurring
          payment. Another card would have the same weak point.
        </p>
      </>
    ),
    visual: () => <Shutdown />,
  },
  {
    id: "nocard",
    title: "So Renew takes the card out of the subscription.",
    text: (
      <>
        <p>
          Many people already hold dollars as stablecoins, bought with naira on a local exchange. What they lack is a way to pay a subscription from that wallet
          without paying by hand every month.
        </p>
        <p>
          Renew is that way. The <b>business</b> lists its plan on Renew, the way it would add a payment link. The <b>customer</b> pays from their own wallet. In between
          is a contract, not a card partner, so there is nothing for anyone to switch off.
        </p>
      </>
    ),
    visual: () => <Flow />,
  },
  {
    id: "sign",
    title: "With Renew, you sign once, and can read what you signed.",
    text: (
      <>
        <p>
          On a business that takes Renew, you agree to one thing: this price, this often, at most this many times. Two signatures, no gas. The first period is paid
          straight away.
        </p>
        <p>The contract holds the business to exactly that. It can&apos;t charge more, charge twice, or charge after you cancel.</p>
      </>
    ),
    visual: () => <Mandate />,
  },
  {
    id: "renews",
    title: "It renews by itself, and tells you first.",
    text: (
      <>
        <p>
          Before each renewal Renew checks your balance. If you&apos;re short, you get a message on Telegram in the language you picked (English, Pidgin, Yoruba, Hausa or French) saying how
          much to add. If a charge fails, your access stays on while Renew retries.
        </p>
        <p>When you&apos;re done, one tap closes it. From that block on, the chain refuses every charge.</p>
      </>
    ),
    visual: () => <Telegram />,
  },
];

export function Story() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section className="story" id="story">
      <div className="shell">
        <div className="story-intro">
          <div className="byline">
            <span className="avatar" aria-hidden="true">A</span>
            <span>
              <b>Ali Oyeleye</b>
              <span>Built Renew after it happened to him</span>
            </span>
          </div>
          <h2>Why this exists: a true story from Nigeria, and why the answer isn&apos;t another card.</h2>
        </div>
        <div className="story-grid">
          <ol className="chapters">
            {CHAPTERS.map((c, i) => (
              <li key={c.id} ref={(el) => { refs.current[i] = el as HTMLDivElement | null; }} data-i={i} className={i === active ? "on" : ""}>
                <span className="ch-n">{String(i + 1).padStart(2, "0")}</span>
                <h3>{c.title}</h3>
                <div className="ch-text">{c.text}</div>
                <div className="ch-visual-inline">{c.visual()}<Reaction mood={MOODS[i]} /></div>
              </li>
            ))}
          </ol>
          <div className="story-stage" aria-hidden="true">
            <div className="stage-frame">
              {CHAPTERS.map((c, i) => (
                <div key={c.id} className={`stage-slide${i === active ? " on" : ""}`}>{c.visual()}</div>
              ))}
            </div>
            <div className="stage-foot">
              <Reaction key={active} mood={MOODS[active]} />
              <div className="stage-dots">
                {CHAPTERS.map((c, i) => <i key={c.id} className={i === active ? "on" : ""} />)}
              </div>
            </div>
          </div>
        </div>
        <div className="story-end">
          <p>
            Renew works when the business takes it, so half of what we built is for businesses: a pay link, a two-line button, signed webhooks, and a dashboard that
            counts the money retries win back.
          </p>
          <div className="row">
            <Link className="btn primary" href="/try">Live a month of Renew in 4 minutes <ArrowIcon /></Link>
            <Link className="btn" href="/merchant">I run a business</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------- chapter pictures ----------------------------- */

function Declined() {
  const cards = [
    { bank: "Naira debit · Mastercard", no: "4821", bal: "₦84,210.55", why: "International limit exceeded" },
    { bank: "Naira debit · Verve", no: "6623", bal: "₦31,900.00", why: "Not permitted to cardholder" },
    { bank: "Naira debit · Visa", no: "0917", bal: "₦12,450.20", why: "Do not honour" },
  ];
  return (
    <div className="v-declined">
      {cards.map((c, i) => (
        <div className="paycard" key={c.no} style={{ ["--i" as string]: i }}>
          <div className="pc-top"><span>{c.bank}</span><span>•••• {c.no}</span></div>
          <div className="pc-bal"><small>Available</small><b>{c.bal}</b></div>
          <div className="pc-row"><span>USD 20.00 · AI subscription</span></div>
          <span className="pc-stamp">Declined<small>{c.why}</small></span>
        </div>
      ))}
    </div>
  );
}

function Shutdown() {
  const apps = ["Barter", "Eversend", "Busha", "Payday", "GetEquity"];
  return (
    <div className="v-shut">
      <div className="vs-mail">
        <div className="vs-head"><span>From: your card app</span><span>17 Jul 2022</span></div>
        <b>Your virtual dollar card is no longer available</b>
        <p>Due to an update from our card partner, the card service will be unavailable for an extended period. Please unlink your card from any recurring payments.</p>
      </div>
      <div className="vs-apps">
        {apps.map((a, i) => <span key={a} style={{ ["--i" as string]: i }}>{a}<i>off</i></span>)}
      </div>
      <p className="vs-src">
        Paraphrased from the notices users received.{" "}
        <a href="https://businessday.ng/technology/article/why-fintechs-are-shutting-down-virtual-dollar-cards-in-nigeria" target="_blank" rel="noreferrer">BusinessDay, July 2022 ↗</a>
      </p>
    </div>
  );
}

function Flow() {
  return (
    <div className="v-flow">
      <div className="vf-row old">
        <span className="vf-node">Customer</span><span className="vf-line" /><span className="vf-node">Card app</span><span className="vf-line" />
        <span className="vf-node x">Card partner<small>can switch it off</small></span><span className="vf-line" /><span className="vf-node">Card network</span><span className="vf-line" /><span className="vf-node">Business</span>
      </div>
      <div className="vf-label">A virtual dollar card: five parties, any one can say no.</div>
      <div className="vf-row new">
        <span className="vf-node">Customer&apos;s wallet<small>stablecoins</small></span><span className="vf-line ok" />
        <span className="vf-node ink">Renew contract<small>price, period, limit</small></span><span className="vf-line ok" />
        <span className="vf-node">Business<small>its own wallet</small></span>
      </div>
      <div className="vf-label">Renew: the customer, the business, and rules both can read.</div>
      <p className="vw-note">Trying it on testnet? You need none of this: a new wallet gets 0.20 tUSD8 to start.</p>
    </div>
  );
}

function Mandate() {
  return (
    <div className="receipt" role="img" aria-label="The mandate Ali signs">
      <div className="rc-h">Standing order</div>
      <div className="rc-s">Renew · QDay Aevum · subscription #4</div>
      <div className="rc-l"><span>Business</span><span>Quill</span></div>
      <div className="rc-l"><span>Price</span><span>0.05 tUSD8</span></div>
      <div className="rc-l"><span>Every</span><span>1 minute</span></div>
      <div className="rc-l"><span>At most</span><span>5 times</span></div>
      <hr />
      <div className="rc-l"><span>Signature 1</span><span>the mandate</span></div>
      <div className="rc-l"><span>Signature 2</span><span>permit: 0.25 max</span></div>
      <div className="rc-l"><span>Gas you pay</span><span>0</span></div>
      <hr />
      <a className="rc-l link" href={txUrl(TX.subscribe) ?? "#"} target="_blank" rel="noreferrer"><span>Subscribed, period 1 paid</span><span>{short(TX.subscribe)} ↗</span></a>
      <span className="ink-stamp good">Signed<small>enforced on chain</small></span>
    </div>
  );
}

function Telegram() {
  return (
    <div className="v-tg">
      <div className="tg-bar"><span className="tg-av">R</span><span><b>Renew</b><small>@renew_aevum_bot</small></span></div>
      <div className="tg-msg">
        <b>Tour plan no fit renew</b>
        <p>We no fit collect 0.05 tUSD8 because money for your wallet no reach. Top up before the grace window close make e no stop.</p>
        <span className="tg-btn">Top up and pay now</span>
      </div>
      <div className="tg-msg">
        <b>Tour plan: payment recovered</b>
        <p>Paid 0.05 tUSD8 for period 3 after a retry. Next renewal in 1 minute.</p>
        <a className="tg-btn" href={txUrl(TX.recovered) ?? "#"} target="_blank" rel="noreferrer">On-chain proof ↗</a>
      </div>
      <div className="tg-msg me">/subs</div>
      <div className="tg-msg">
        <p className="mono">#4 Tour plan: 0.05 tUSD8 every minute, 3/5 paid, closed</p>
      </div>
    </div>
  );
}
