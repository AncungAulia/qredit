"use client";

import { useEffect, useRef } from "react";
import { gsap, MOTION_OK } from "@/lib/gsap";

type Part = string | { src: string };

/** The three lines of the statement, with a glass mark inside each. */
const LINES: Part[][] = [
  ["Lenders fund", { src: "/agents/counterparty.webp" }, "agent businesses."],
  ["The chain", { src: "/glass/lock.webp" }, "keeps the rules,"],
  ["and every sale", { src: "/coins/coin-2.webp" }, "repays lenders first."],
];

/**
 * One sentence that says what Qredit is. While the section scrolls through the viewport every word turns from grey
 * to black in reading order, and the marks fade in with their neighbours. Colour only, no movement; with reduced
 * motion every word is black from the start.
 */
export function Statement() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const parts = el.querySelectorAll<HTMLElement>("[data-part]");
      gsap.set(parts, { opacity: (_i, t: HTMLElement) => (t.dataset.part === "mark" ? 0.4 : 1) });
      gsap.set(el.querySelectorAll("[data-part=word]"), { color: "var(--text-tertiary)" });
      gsap
        .timeline({ scrollTrigger: { trigger: el, start: "top 80%", end: "bottom 30%", scrub: true } })
        .to(parts, { color: "var(--text-primary)", opacity: 1, stagger: 0.1, ease: "none", duration: 0.1 });
    });
    return () => mm.revert();
  }, []);

  return (
    <section ref={root} aria-label="What Qredit is" className="px-4 pt-24 pb-16 md:pt-[140px] md:pb-[72px]">
      <p className="mx-auto flex max-w-[960px] flex-col items-center gap-2.5 text-center text-[26px] leading-[1.25] font-medium tracking-[-0.9px] text-text-primary md:text-[52px] md:tracking-[-1.6px]">
        {LINES.map((line, i) => (
          <span key={i} className="flex flex-wrap items-center justify-center gap-x-2.5 md:gap-x-3.5">
            {line.map((part, j) =>
              typeof part === "string" ? (
                part.split(" ").map((word, k) => (
                  // The trailing space keeps the words apart when the sentence is read aloud or copied; the flex gap
                  // does the visual spacing.
                  <span key={`${j}-${k}`} data-part="word">
                    {`${word} `}
                  </span>
                ))
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- decorative inline mark
                <img
                  key={j}
                  data-part="mark"
                  src={part.src}
                  alt=""
                  aria-hidden
                  draggable={false}
                  className="inline-block h-[30px] w-auto object-contain md:h-[60px]"
                />
              ),
            )}
          </span>
        ))}
      </p>
    </section>
  );
}
