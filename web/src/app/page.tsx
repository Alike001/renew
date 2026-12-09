"use client";

import { useConfig } from "@/lib/api";
import { Compare, HowItWorks } from "@/components/landing/Explain";
import { Hero } from "@/components/landing/Hero";
import { Lifecycle } from "@/components/landing/Lifecycle";
import { BuiltOn, Doors, Faq, FinalCta, Promises } from "@/components/landing/Sections";
import { Story } from "@/components/landing/Story";

export default function Home() {
  const { data: cfg } = useConfig();
  return (
    <main className="landing">
      <Hero />
      <HowItWorks />
      <Story />
      <Compare />
      <section className="band alt" id="real">
        <div className="shell">
          <div className="section-head">
            <h2>One real subscription, start to finish.</h2>
            <p>Six steps of subscription #4 on Aevum. Each line on the receipt is a transaction you can open, including the charge the contract refused.</p>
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
