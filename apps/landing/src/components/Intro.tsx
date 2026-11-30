"use client";

import { useEffect, useRef } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { gsap, MOTION_OK } from "@/lib/gsap";
import { INTRO_DONE, INTRO_LIFT } from "@/lib/intro";

const [MARK, LETTERS] = LOGO_ART.paths;

// The Corner Q inside the logo (viewBox 66 x 18.19; measured box 0..15.62 x 0.16..15.78): its centre, and a mask
// ring from radius 3.5 to 8.3, which covers the Q's ring with room to spare (the counter inside is empty anyway).
const CX = 7.81;
const CY = 7.97;
const RING_R = 5.9;
const RING_W = 4.8;
// The corner square starts a little left of and above the centre, and the ring runs 10 degrees into the corner's
// quarter at both ends, so the pieces overlap and no hairline seam shows where they meet.
const CORNER_START = 0.5;
const CORNER = 8.9; // from just before the centre past the corner point (15.62, 15.78)
const RING_ARC = 0.81; // three quarters of the circle plus 10 degrees at each end
const RING_ROTATE = 80; // start 10 degrees before the bottom

/**
 * The intro, "the Q locks": on the page white the Corner Q's ring draws round from the bottom through three
 * quarters, its hard bottom-right corner clicks into place, and "redit" opens beside it. Then the cover lifts with a
 * curved lower edge while the hero builds underneath (Hero listens for INTRO_LIFT). It plays on every load and
 * cannot be skipped. With reduced motion the whole logo shows at once, holds, and the cover fades out.
 */
export function Intro() {
  const cover = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = cover.current;
    const root = document.documentElement;
    if (!el || root.dataset.intro !== "play") return;
    window.scrollTo(0, 0);
    const q = gsap.utils.selector(el);
    const lift = () => {
      root.dataset.intro = "lift";
      window.dispatchEvent(new Event(INTRO_LIFT));
    };
    const done = () => {
      root.dataset.intro = "done";
      window.dispatchEvent(new Event(INTRO_DONE));
    };

    if (!window.matchMedia(MOTION_OK).matches) {
      const still = gsap
        .timeline()
        .set(q("[data-ring]"), { strokeDashoffset: 0 })
        .set(q("[data-corner]"), { attr: { width: CORNER, height: CORNER } })
        .set(q("[data-mask-group]"), { attr: { mask: "none" } })
        .set(q("[data-letters-clip]"), { attr: { width: 50 } })
        .call(lift, undefined, 1.1)
        .to(el, { autoAlpha: 0, duration: 0.3, ease: "none" }, 1.1)
        .call(done);
      return () => {
        still.kill();
      };
    }

    // The drawing starts once the page has loaded and gone quiet (at most about 2 s in); started earlier, the page's
    // own start-up work landed in the middle of the ring and made it stutter. The cover is plain white meanwhile.
    const tl = gsap.timeline({ paused: true });
    tl.to(q("[data-ring]"), { strokeDashoffset: 0, duration: 0.9, ease: "power2.inOut" })
      // The corner grows from the centre of the Q out to its hard bottom-right point and clicks in with a small overshoot.
      .to(q("[data-corner]"), { attr: { width: CORNER, height: CORNER }, duration: 0.42, ease: "back.out(2.4)" }, 0.78)
      // Once whole, the mask is dropped: the Q is the plain logo shape, with no edge of the mask pieces left.
      .set(q("[data-mask-group]"), { attr: { mask: "none" } }, 1.22)
      .fromTo(q("[data-mark]"), { scale: 0.94 }, { scale: 1, svgOrigin: `${CX} ${CY}`, duration: 0.5, ease: "back.out(3)" }, 0.8)
      .to(q("[data-letters-clip]"), { attr: { width: 50 }, duration: 0.6, ease: "power3.inOut" }, 1.05)
      // A short hold on the whole logo, then the cover lifts.
      .addLabel("lift", "+=0.3")
      .call(lift, undefined, "lift")
      .to(el, { yPercent: -101, duration: 0.75, ease: "power4.inOut" }, "lift")
      .fromTo(q("[data-lip]"), { scaleY: 0 }, { scaleY: 1, duration: 0.34, ease: "power2.in" }, "lift")
      .to(q("[data-lip]"), { scaleY: 0, duration: 0.41, ease: "power2.out" }, "lift+=0.34")
      .call(done);

    let cancelled = false;
    const loaded = new Promise<void>((resolve) => {
      if (document.readyState === "complete") resolve();
      else window.addEventListener("load", () => resolve(), { once: true });
    });
    const cap = new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
    void Promise.race([loaded, cap]).then(() => {
      // Then wait for a quiet moment (React and the images settle just after load), and start on a fresh frame.
      const start = () =>
        requestAnimationFrame(() => {
          if (cancelled) return;
          performance.mark("qredit:intro-start");
          tl.play();
        });
      // Safari has no requestIdleCallback.
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(start, { timeout: 600 });
      else setTimeout(start, 120);
    });

    return () => {
      cancelled = true;
      tl.kill();
    };
  }, []);

  return (
    <div
      ref={cover}
      data-intro-cover
      aria-hidden
      className="fixed inset-0 z-[70] hidden place-items-center bg-bg text-text-primary will-change-transform"
    >
      <svg viewBox={`0 0 ${LOGO_ART.width} ${LOGO_ART.height}`} className="w-[min(62vw,320px)] overflow-visible">
        <defs>
          {/* The ring and the corner are masks over the real logo shape, so the slit and the corner stay exact. */}
          <mask id="intro-mark" maskUnits="userSpaceOnUse" x="-2" y="-2" width="22" height="22">
            <circle
              data-ring
              cx={CX}
              cy={CY}
              r={RING_R}
              fill="none"
              stroke="#fff"
              strokeWidth={RING_W}
              pathLength={1}
              strokeDasharray={`${RING_ARC} 1`}
              strokeDashoffset={RING_ARC}
              transform={`rotate(${RING_ROTATE} ${CX} ${CY})`}
            />
            <rect data-corner x={CX - CORNER_START} y={CY - CORNER_START} width={0} height={0} fill="#fff" />
          </mask>
          <clipPath id="intro-letters">
            <rect data-letters-clip x={16.4} y={-2} width={0} height={24} />
          </clipPath>
        </defs>
        {/* Mask and clip sit on plain groups: on the paths they would move with each path's own transform. */}
        <g data-mask-group mask="url(#intro-mark)">
          <g data-mark>
            <path transform={MARK.transform} d={MARK.d} fillRule="evenodd" fill="currentColor" />
          </g>
        </g>
        <g clipPath="url(#intro-letters)">
          <path transform={LETTERS.transform} d={LETTERS.d} fill="currentColor" />
        </g>
      </svg>
      {/* The curved lower edge that stretches as the cover lifts, like a drop being pulled up. */}
      <div data-lip className="absolute inset-x-0 top-full h-[14vh] origin-top rounded-b-[50%] bg-bg" />
    </div>
  );
}
