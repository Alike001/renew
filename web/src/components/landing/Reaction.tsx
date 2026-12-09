/**
 * A line-drawn person reading their phone, drawn in the site's ink. The face changes with the story:
 * stuck at checkout, worried by a shutdown notice, curious, then calm when the renewal just happens.
 */
export type Mood = "annoyed" | "worried" | "curious" | "sure" | "calm";

const SAY: Record<Mood, string> = {
  annoyed: "Declined? There's money on it!",
  worried: "Unlink every recurring payment?",
  curious: "Pay straight from my wallet?",
  sure: "Price, period, limit. Okay.",
  calm: "It renewed. I didn't do anything.",
};

export function Reaction({ mood }: { mood: Mood }) {
  const brows: Record<Mood, string> = {
    annoyed: "M47 47 L57 51 M83 51 L93 47",
    worried: "M47 50 L57 46 M83 46 L93 50",
    curious: "M47 46 Q52 43 57 46 M83 44 Q88 41 93 44",
    sure: "M47 48 L57 48 M83 48 L93 48",
    calm: "M47 47 Q52 45 57 47 M83 47 Q88 45 93 47",
  };
  const mouth: Record<Mood, string> = {
    annoyed: "M60 76 Q70 70 80 76",
    worried: "M61 76 Q65 73 70 76 Q75 79 79 76",
    curious: "M66 75 Q70 79 74 75 Q70 72 66 75",
    sure: "M61 74 L79 74",
    calm: "M59 72 Q70 82 81 72",
  };
  const eyes = mood === "calm" ? (
    <path d="M49 58 Q52 55 55 58 M85 58 Q88 55 91 58" />
  ) : (
    <>
      <circle cx="52" cy="58" r="2.6" fill="currentColor" stroke="none" />
      <circle cx="88" cy="58" r="2.6" fill="currentColor" stroke="none" />
    </>
  );
  const screen = mood === "annoyed" || mood === "worried" ? "var(--bad)" : mood === "calm" ? "var(--good)" : "var(--ink)";
  return (
    <figure className={`reaction m-${mood}`} aria-hidden="true">
      <span className="r-say">{SAY[mood]}</span>
      <svg viewBox="0 0 140 150" width="118" height="126" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {/* shoulders */}
        <path d="M14 150 Q18 112 52 104 L88 104 Q122 112 126 150" />
        {/* neck */}
        <path d="M60 92 L60 104 M80 92 L80 104" />
        {/* head and hair */}
        <ellipse cx="70" cy="58" rx="32" ry="36" fill="var(--paper)" />
        <path d="M39 50 Q40 20 70 20 Q100 20 101 50 Q92 34 70 33 Q48 34 39 50 Z" fill="currentColor" />
        {/* ears */}
        <path d="M38 56 Q32 58 36 66 M102 56 Q108 58 104 66" />
        <path d={brows[mood]} />
        {eyes}
        <path d="M70 60 L67 68 L72 68" strokeWidth="2" />
        <path d={mouth[mood]} />
        {mood === "annoyed" ? <path d="M104 30 l6 -6 M108 38 l8 -2" stroke="var(--bad)" /> : null}
        {mood === "worried" ? <path d="M102 40 q3 6 0 9 q-3 -3 0 -9" fill="var(--paper)" strokeWidth="1.8" /> : null}
        {/* phone in hand */}
        <g transform="rotate(-8 104 124)">
          <rect x="92" y="104" width="26" height="42" rx="4" fill="var(--paper)" />
          <rect x="96" y="110" width="18" height="24" rx="1.5" fill={screen} stroke="none" opacity="0.9" />
        </g>
        <path d="M84 150 Q86 134 96 128" />
      </svg>
    </figure>
  );
}
