import Link from "next/link";
import { ArrowIcon } from "@/components/Icons";

/** Right under the hero: what Renew is, in three steps, each with a small picture of the real screen. */
export function HowItWorks() {
  return (
    <section className="band how" id="how">
      <div className="shell">
        <div className="section-head">
          <h2>How Renew works. No card at any step.</h2>
          <p>Think of a payment link that renews. The business sets the price once, the customer approves once from their wallet, and Renew collects every period after that.</p>
        </div>
        <ol className="how-grid">
          <li>
            <span className="how-n">1 · The business</span>
            <h3>Creates a plan and shares a pay link</h3>
            <p>Price, how often, how many times. One transaction. Then a link, or a two-line button on its site.</p>
            <div className="how-pic">
              <div className="hp-row"><b>Quill Pro</b><span className="mono">5.00 tUSD8 / month</span></div>
              <div className="hp-link"><span className="mono">renew.iamalikex.tech/pay/4</span><span className="hp-btn">Copy link</span></div>
            </div>
          </li>
          <li>
            <span className="how-n">2 · The customer</span>
            <h3>Approves once from their own wallet</h3>
            <p>Two signatures, no gas. The approval is capped: this price, this often, at most this many times. First period paid now.</p>
            <div className="how-pic">
              <div className="hp-row"><span>You agree to</span><b className="mono">5.00 × 12 max</b></div>
              <div className="hp-row muted"><span>Card number needed</span><b>none</b></div>
              <span className="hp-cta">Sign and subscribe</span>
            </div>
          </li>
          <li>
            <span className="how-n">3 · Renew</span>
            <h3>Collects every period, by itself</h3>
            <p>Warns the customer before they run short, retries if a payment fails, and stops the second they cancel. The business gets paid and a webhook.</p>
            <div className="how-pic">
              <div className="hp-note good"><b>Renewed by itself</b><span className="mono">+5.00</span></div>
              <div className="hp-note warn"><b>Short tomorrow: top up 2.10</b><span>Pidgin</span></div>
              <div className="hp-note rec"><b>Recovered after retry</b><span className="mono">+5.00</span></div>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

const ROWS: [string, string, string, string, string][] = [
  ["Works when the bank blocks dollar payments", "no", "yes", "yes", "yes"],
  ["Nobody in the middle can switch it off", "no", "no", "yes", "yes"],
  ["Renews without you doing anything", "yes", "yes", "no", "yes"],
  ["Warns you before you run short", "no", "no", "no", "yes"],
  ["Can never take more than you agreed", "no", "no", "yes", "yes"],
  ["Cancel is enforced, not requested", "no", "no", "yes", "yes"],
];

/** After the story: the four ways people pay a dollar subscription today, side by side. */
export function Compare() {
  return (
    <section className="band" id="compare">
      <div className="shell">
        <div className="section-head">
          <h2>Four ways to pay a dollar subscription. One keeps working.</h2>
          <p>What people in Nigeria use today, against what renewal day needs. Renew is the only column that pays automatically with nobody able to switch it off.</p>
        </div>
        <p className="swipe-hint">Swipe the table to see the Renew column →</p>
        <div className="table-wrap">
          <table className="compare">
            <thead>
              <tr><th /><th>Naira card</th><th>Virtual dollar card</th><th>Stablecoins, paid by hand</th><th className="me">Renew</th></tr>
            </thead>
            <tbody>
              {ROWS.map(([q, ...v]) => (
                <tr key={q}><th>{q}</th>{v.map((x, i) => <td key={i} className={`${x}${i === 3 ? " me" : ""}`}>{x === "yes" ? "✓" : "✕"}<span className="sr">{x}</span></td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="vs-stripe">
          <p>
            <b>The model is proven.</b> Stripe launched the same idea, stablecoin subscriptions from the customer&apos;s wallet, in October 2025, but only for US
            businesses, still in private preview a year later. Renew is that model for the businesses Stripe leaves out, on QDay.
          </p>
          <Link className="btn" href="/merchant">See the business side <ArrowIcon /></Link>
        </div>
      </div>
    </section>
  );
}
