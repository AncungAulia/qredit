"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import { gsap, MOTION_OK, ScrollTrigger } from "@/lib/gsap";
import { whenIntro } from "@/lib/intro";

/** Space kept above a section when a link scrolls to it. */
const ANCHOR_OFFSET = -24;

/**
 * Smooth scrolling with Lenis, driven by the GSAP ticker so ScrollTrigger reads the same position. In-page links
 * ("#how", "#top") glide to their section without putting the "#…" in the address. With reduced motion the page
 * keeps the browser's own scrolling and the links jump.
 */
export function SmoothScroll() {
  useEffect(() => {
    let lenis: Lenis | null = null;
    let tick: ((time: number) => void) | null = null;
    if (window.matchMedia(MOTION_OK).matches) {
      // A low lerp lets the page glide a little after each wheel step.
      const l = new Lenis({ lerp: 0.075, wheelMultiplier: 0.9, autoRaf: false });
      l.on("scroll", ScrollTrigger.update);
      tick = (time: number) => l.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      lenis = l;
    }
    // The page stays still while the intro plays; positions are measured again once it is gone.
    if (lenis && document.documentElement.dataset.intro !== "skip") lenis.stop();
    const stopIntroWait = whenIntro("done", () => {
      lenis?.start();
      ScrollTrigger.refresh();
    });

    const scrollTo = (target: HTMLElement) => {
      if (lenis) lenis.scrollTo(target, { offset: ANCHOR_OFFSET, duration: 1.2 });
      else window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY + ANCHOR_OFFSET });
    };

    // An address that already carries a "#…" (an old link) lands on its section, then the hash is dropped. It waits
    // a moment because the Next.js router writes the address once more right after the page starts.
    let clearHash = 0;
    if (window.location.hash) {
      const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
      if (target) requestAnimationFrame(() => scrollTo(target));
      clearHash = window.setTimeout(() => {
        history.replaceState(history.state, "", window.location.pathname + window.location.search);
      }, 300);
    }

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href^='#']");
      const target = link ? document.getElementById(link.getAttribute("href")!.slice(1)) : null;
      if (!target) return;
      e.preventDefault();
      scrollTo(target);
    };
    document.addEventListener("click", onClick);

    return () => {
      stopIntroWait();
      window.clearTimeout(clearHash);
      document.removeEventListener("click", onClick);
      if (tick) gsap.ticker.remove(tick);
      lenis?.destroy();
    };
  }, []);
  return null;
}
