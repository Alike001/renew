"use client";

import { useConfig } from "@/lib/api";
import { Hero } from "@/components/landing/Hero";
import { Lifecycle } from "@/components/landing/Lifecycle";
import { BuiltOn, Doors, Faq, FinalCta, Problem, Promises } from "@/components/landing/Sections";

export default function Home() {
  const { data: cfg } = useConfig();
  return (
    <main className="landing">
      <Hero />
      <Problem />
      <section className="band" id="how" style={{ background: "var(--card-2)" }}>
        <div className="shell">
          <div className="section-head">
            <div className="stack">
              <span className="eyebrow">How it works</span>
              <h2>One subscription, start to finish. On Aevum, for real.</h2>
            </div>
            <p>Six steps from the live tour, subscription #4. Each one is a transaction you can open, including the charge the contract refused.</p>
          </div>
          <Lifecycle />
        </div>
      </section>
      <Doors />
      <Promises />
      <BuiltOn />
      <Faq />
      <FinalCta live={cfg?.demo.livePlan ?? 4} />
    </main>
  );
}
