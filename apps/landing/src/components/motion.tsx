"use client";

import { Fragment, useEffect, useRef, type ElementType, type ReactNode } from "react";
import { gsap, MOTION_OK, ScrollTrigger } from "@/lib/gsap";
import { cn } from "@/lib/utils";

/**
 * Text whose words slide up from behind a mask (as on the HelloNear landing). Each word sits in its own clipped
 * box, so it rises out of nothing. Screen readers get the sentence whole from a visually hidden copy; the animated
 * boxes are hidden from them, because separate inline-block boxes are read without the spaces between them.
 * A RevealText around it plays the motion.
 */
export function MaskedWords({ text }: { text: string }) {
  const words = text.split(" ");
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.map((w, i) => (
          // The space sits between the boxes: inside an inline-block it would be trimmed away.
          <Fragment key={i}>
            <span className="inline-block overflow-hidden pb-[0.1em] align-bottom">
              <span data-rv-word className="inline-block">
                {w}
              </span>
            </span>
            {i < words.length - 1 && " "}
          </Fragment>
        ))}
      </span>
    </>
  );
}

/**
 * Plays the entrance of the text inside it once it scrolls into view, and reverses it when the page scrolls back
 * above: the masked words of its headings rise word by word, then every [data-rv-item] slides up 30 px and fades in.
 * With reduced motion everything simply shows.
 */
export function RevealText({
  as: Tag = "div",
  children,
  className,
  start = "top 85%",
  immediate = false,
}: {
  as?: ElementType;
  children: ReactNode;
  className?: string;
  /** ScrollTrigger start; the default plays when the block's top passes 85 % of the viewport. */
  start?: string;
  /** Play on mount instead of on scroll (the hero). */
  immediate?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const q = gsap.utils.selector(el);
      const tl = gsap
        .timeline({ paused: true })
        .fromTo(q("[data-rv-word]"), { yPercent: 110 }, { yPercent: 0, duration: 0.7, stagger: 0.07, ease: "power3.out" })
        .fromTo(
          q("[data-rv-item]"),
          { y: 30, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.5, stagger: 0.1, ease: "power2.out" },
          0.35,
        );
      if (immediate) {
        tl.delay(0.15).play();
        return;
      }
      const st = ScrollTrigger.create({
        trigger: el,
        start,
        onEnter: () => tl.play(),
        onLeaveBack: () => tl.reverse(),
      });
      // A block already past its start on load (a reload halfway down) shows at once.
      if (window.scrollY > st.start) tl.progress(1);
    });
    return () => mm.revert();
  }, [start, immediate]);
  return (
    <Tag ref={ref} className={className}>
      {children}
    </Tag>
  );
}

/**
 * An image that opens with the scroll: it starts as a smaller rounded window in the middle of its frame and widens to
 * the full frame while the picture inside settles from a slight zoom (clip-path reveal, scrubbed). Only clip-path and
 * transform change, so nothing is laid out while scrolling. With reduced motion the image is simply there.
 */
export function ClipReveal({
  src,
  className,
  imgClassName,
  radius = 28,
}: {
  src: string;
  className?: string;
  imgClassName?: string;
  radius?: number;
}) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frame.current;
    const img = el?.querySelector("img");
    if (!el || !img) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      const scrub = { trigger: el, start: "top 95%", end: "top 35%", scrub: 0.6 };
      gsap.fromTo(
        el,
        { clipPath: `inset(16% 14% 16% 14% round ${radius}px)` },
        { clipPath: `inset(0% 0% 0% 0% round ${radius}px)`, ease: "none", scrollTrigger: scrub },
      );
      gsap.fromTo(img, { scale: 1.22 }, { scale: 1, ease: "none", scrollTrigger: scrub });
    });
    return () => mm.revert();
  }, [radius]);
  return (
    <div ref={frame} className={cn("overflow-hidden", className)} style={{ borderRadius: radius }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- art at a fixed aspect */}
      <img src={src} alt="" aria-hidden loading="lazy" draggable={false} className={cn("will-change-transform", imgClassName)} />
    </div>
  );
}
