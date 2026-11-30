"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { gsap, MOTION_OK } from "@/lib/gsap";
import { INTRO_DONE, INTRO_LIFT } from "@/lib/intro";

const MARK = LOGO_ART.paths[0];

// The Corner Q inside the logo art (measured box 0..15.62 x 0.16..15.78) and its centre. The view box is a square
// around that centre, so the Q turns about the middle of its own box.
const CX = 7.81;
const CY = 7.97;
const HALF = 8.3;
const VIEW_BOX = `${CX - HALF} ${CY - HALF} ${HALF * 2} ${HALF * 2}`;
/** Each quarter piece runs this far past the centre lines, so the pieces overlap and no seam shows between them. */
const OVERLAP = 0.35;

/** The ring's three quarters in drawing order (bottom-left, top-left, top-right), then the hard corner. */
const QUARTERS = [
  { id: "bl", x: -1, y: CY - OVERLAP, w: CX + 1 + OVERLAP, h: 10 },
  { id: "tl", x: -1, y: -1, w: CX + 1 + OVERLAP, h: CY + 1 + OVERLAP },
  { id: "tr", x: CX - OVERLAP, y: -1, w: 10, h: CY + 1 + OVERLAP },
];
const CORNER = { id: "br", x: CX - OVERLAP, y: CY - OVERLAP, w: 10, h: 10 };

/** Evensix's loader curve for the turn: a slow start and a soft landing (the exit plays it backward). */
const TURN_IN = "cubic-bezier(0.56, 0, 0.46, 1)";

const layer = "absolute inset-0 h-full w-full";
const centred: CSSProperties = { transformOrigin: "50% 50%" };

/** One quarter of the Q, cut once by a static clip; it then only moves, so the GPU composites it without repainting. */
function Piece({ part, attr }: { part: typeof CORNER; attr: string }) {
  return (
    <svg {...{ [attr]: "" }} viewBox={VIEW_BOX} className={`${layer} opacity-0 will-change-transform`} style={centred}>
      <clipPath id={`intro-${part.id}`}>
        <rect x={part.x} y={part.y} width={part.w} height={part.h} />
      </clipPath>
      {/* The clip sits on a group: on the path it would move with the path's own transform. */}
      <g clipPath={`url(#intro-${part.id})`}>
        <path transform={MARK.transform} d={MARK.d} fillRule="evenodd" fill="currentColor" />
      </g>
    </svg>
  );
}

/**
 * The intro, after the Evensix loader: only the Corner Q, centred on the page white.
 * - In: the whole Q turns from 60 degrees to rest and grows a little, while its ring's three quarters grow out of the
 *   centre and turn into place one after another, and the hard corner grows out and clicks in. Nothing fades.
 * - A short hold.
 * - Out: the entrance played backward, a little quicker: the corner goes first, the quarters shrink and turn back in
 *   reverse order, and the Q turns back to 60 degrees.
 * - Then the cover lifts with a curved lower edge while the hero builds underneath (Hero listens for INTRO_LIFT).
 *
 * Everything that moves is a transform or opacity on its own layer, so the GPU runs it without repainting (an animated
 * SVG mask had stuttered on slower machines). It plays on every load and cannot be skipped. With reduced motion the Q
 * shows still, holds, and the cover fades out.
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
        .set(q("[data-q-whole]"), { autoAlpha: 1 })
        .call(lift, undefined, 1.1)
        .to(el, { autoAlpha: 0, duration: 0.3, ease: "none" }, 1.1)
        .call(done);
      return () => {
        still.kill();
      };
    }

    const pieces = q("[data-q-quarter], [data-q-corner]");
    const whole = q("[data-q-whole]");

    // The entrance, built once and never played on its own: the main timeline scrubs it forward to bring the Q in, and
    // backward to take it out, so the exit is the entrance in reverse. Nothing fades: the pieces are opaque and grow
    // from nothing.
    const enter = gsap.timeline({ paused: true });
    enter
      // The whole mark turns from 60 degrees to rest and grows a little, Evensix's in-curve.
      .fromTo(q("[data-q]"), { rotate: 60, scale: 0.82 }, { rotate: 0, scale: 1, duration: 0.75, ease: TURN_IN }, 0)
      // Each quarter of the ring grows out of the centre while it turns into place.
      .fromTo(
        q("[data-q-quarter]"),
        { rotate: -65, scale: 0 },
        { rotate: 0, scale: 1, duration: 0.5, stagger: 0.12, ease: "power3.out" },
        0.05,
      )
      // The hard corner grows out and clicks in with a small overshoot.
      .fromTo(q("[data-q-corner]"), { scale: 0 }, { scale: 1, duration: 0.42, ease: "back.out(2.6)" }, 0.48);
    const IN = enter.duration();

    const tl = gsap.timeline({ paused: true });
    tl.set(pieces, { autoAlpha: 1 }, 0)
      .add(enter.tweenFromTo(0, IN, { ease: "none" }), 0)
      // Whole: the pieces give way to the plain logo shape for the hold, so no edge of the cut is left.
      .set(whole, { autoAlpha: 1 }, IN)
      .set(pieces, { autoAlpha: 0 }, IN)
      // Out: the same pieces again, and the entrance played backward, a little quicker.
      .addLabel("out", IN + 0.5)
      .set(pieces, { autoAlpha: 1 }, "out")
      .set(whole, { autoAlpha: 0 }, "out")
      .add(enter.tweenFromTo(IN, 0, { duration: 0.7, ease: "none" }), "out")
      // Then the curtain: the cover lifts with a curved lower edge while the hero builds.
      .addLabel("lift", "out+=0.72")
      .call(lift, undefined, "lift")
      .to(el, { yPercent: -101, duration: 0.75, ease: "power4.inOut" }, "lift")
      .fromTo(q("[data-lip]"), { scaleY: 0 }, { scaleY: 1, duration: 0.34, ease: "power2.in" }, "lift")
      .to(q("[data-lip]"), { scaleY: 0, duration: 0.41, ease: "power2.out" }, "lift+=0.34")
      .call(done);

    // The motion starts once the page has loaded and gone quiet (at most about 2 s in), so the page's own start-up
    // work does not land in the middle of it. The cover is plain white meanwhile.
    let cancelled = false;
    const loaded = new Promise<void>((resolve) => {
      if (document.readyState === "complete") resolve();
      else window.addEventListener("load", () => resolve(), { once: true });
    });
    const cap = new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
    void Promise.race([loaded, cap]).then(() => {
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
      enter.kill();
    };
  }, []);

  return (
    <div
      ref={cover}
      data-intro-cover
      aria-hidden
      className="fixed inset-0 z-[70] hidden place-items-center bg-bg text-text-primary will-change-transform"
    >
      <div className="relative size-[clamp(84px,9vw,120px)]">
        <div data-q className={`${layer} will-change-transform`} style={centred}>
          {QUARTERS.map((part) => (
            <Piece key={part.id} part={part} attr="data-q-quarter" />
          ))}
          <Piece part={CORNER} attr="data-q-corner" />
          <svg data-q-whole viewBox={VIEW_BOX} className={`${layer} opacity-0`}>
            <path transform={MARK.transform} d={MARK.d} fillRule="evenodd" fill="currentColor" />
          </svg>
        </div>
      </div>
      {/* The curved lower edge that stretches as the cover lifts, like a drop being pulled up. */}
      <div data-lip className="absolute inset-x-0 top-full h-[14vh] origin-top rounded-b-[50%] bg-bg" />
    </div>
  );
}
