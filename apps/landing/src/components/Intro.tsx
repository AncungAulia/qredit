"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { gsap, MOTION_OK } from "@/lib/gsap";
import { INTRO_DONE, INTRO_LIFT } from "@/lib/intro";

const [MARK, LETTERS] = LOGO_ART.paths;
const VIEW_BOX = `0 0 ${LOGO_ART.width} ${LOGO_ART.height}`;

// The Corner Q inside the logo (viewBox 66 x 18.19; measured box 0..15.62 x 0.16..15.78) and its centre.
const CX = 7.81;
const CY = 7.97;
/** Each quarter piece runs this far past the centre lines, so the pieces overlap and no seam shows between them. */
const OVERLAP = 0.35;
/** The Q's centre as a CSS transform origin on a layer that spans the whole logo. */
const Q_ORIGIN = `${((CX / LOGO_ART.width) * 100).toFixed(3)}% ${((CY / LOGO_ART.height) * 100).toFixed(3)}%`;
/** Where "redit" starts, as a share of the logo width (its box begins at x 16.85). */
const LETTERS_LEFT = `${((16.4 / LOGO_ART.width) * 100).toFixed(3)}%`;

/** The ring's three quarters in drawing order (bottom-left, top-left, top-right), then the hard corner. */
const QUARTERS = [
  { id: "bl", x: -1, y: CY - OVERLAP, w: CX + 1 + OVERLAP, h: 10 },
  { id: "tl", x: -1, y: -1, w: CX + 1 + OVERLAP, h: CY + 1 + OVERLAP },
  { id: "tr", x: CX - OVERLAP, y: -1, w: 10, h: CY + 1 + OVERLAP },
];
const CORNER = { id: "br", x: CX - OVERLAP, y: CY - OVERLAP, w: 10, h: 10 };

const layer = "absolute inset-0 h-full w-full";
const origin: CSSProperties = { transformOrigin: Q_ORIGIN };

/** One quarter of the Q, cut once by a static clip; it then only moves, so the GPU composites it without repainting. */
function Piece({ part, attr }: { part: typeof CORNER; attr: string }) {
  return (
    <svg {...{ [attr]: "" }} viewBox={VIEW_BOX} className={`${layer} opacity-0 will-change-transform`} style={origin}>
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
 * The intro, "the Q locks": on the page white the Corner Q's ring turns into place a quarter at a time (bottom-left,
 * top-left, top-right), its hard bottom-right corner clicks in with a small overshoot, and "redit" is uncovered beside
 * it. Then the cover lifts with a curved lower edge while the hero builds underneath (Hero listens for INTRO_LIFT).
 *
 * Everything that moves is a transform or opacity on its own layer, so the GPU runs it without repainting: an earlier
 * version drew the ring through an animated SVG mask, which had to be repainted every frame and stuttered on slower
 * machines. Once the Q is whole the pieces give way to the plain logo shape.
 *
 * It plays on every load and cannot be skipped. With reduced motion the whole logo shows at once, holds, and the
 * cover fades out.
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
        .set(q("[data-letters-cover]"), { scaleX: 0 })
        .call(lift, undefined, 1.1)
        .to(el, { autoAlpha: 0, duration: 0.3, ease: "none" }, 1.1)
        .call(done);
      return () => {
        still.kill();
      };
    }

    const tl = gsap.timeline({ paused: true });
    tl.fromTo(
      q("[data-q-quarter]"),
      { rotate: -65, autoAlpha: 0 },
      { rotate: 0, autoAlpha: 1, duration: 0.55, stagger: 0.17, ease: "power3.out" },
      0,
    )
      // The hard corner clicks in from the centre with a small overshoot, and the whole Q gives a short pulse.
      .fromTo(
        q("[data-q-corner]"),
        { scale: 0.35, autoAlpha: 0 },
        { scale: 1, autoAlpha: 1, duration: 0.45, ease: "back.out(2.6)" },
        0.62,
      )
      .fromTo(q("[data-q]"), { scale: 0.95 }, { scale: 1, duration: 0.5, ease: "back.out(3)" }, 0.66)
      // Whole: the pieces give way to the plain logo shape, so no edge of the cut is left.
      .set(q("[data-q-whole]"), { autoAlpha: 1 }, 1.12)
      .set(q("[data-q-quarter], [data-q-corner]"), { autoAlpha: 0 }, 1.12)
      .to(q("[data-letters-cover]"), { scaleX: 0, duration: 0.6, ease: "power3.inOut" }, 0.95)
      // A short hold on the whole logo, then the cover lifts.
      .addLabel("lift", "+=0.3")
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
    };
  }, []);

  return (
    <div
      ref={cover}
      data-intro-cover
      aria-hidden
      className="fixed inset-0 z-[70] hidden place-items-center bg-bg text-text-primary will-change-transform"
    >
      <div className="relative aspect-[66/18.1931] w-[min(62vw,320px)]">
        <div data-q className={`${layer} will-change-transform`} style={origin}>
          {QUARTERS.map((part) => (
            <Piece key={part.id} part={part} attr="data-q-quarter" />
          ))}
          <Piece part={CORNER} attr="data-q-corner" />
          <svg data-q-whole viewBox={VIEW_BOX} className={`${layer} opacity-0`}>
            <path transform={MARK.transform} d={MARK.d} fillRule="evenodd" fill="currentColor" />
          </svg>
        </div>
        <svg viewBox={VIEW_BOX} className={layer}>
          <path transform={LETTERS.transform} d={LETTERS.d} fill="currentColor" />
        </svg>
        {/* A strip of page white over "redit" that shrinks to the right, uncovering the letters from the left. */}
        <div
          data-letters-cover
          className="absolute -inset-y-[20%] right-[-2%] origin-right bg-bg will-change-transform"
          style={{ left: LETTERS_LEFT }}
        />
      </div>
      {/* The curved lower edge that stretches as the cover lifts, like a drop being pulled up. */}
      <div data-lip className="absolute inset-x-0 top-full h-[14vh] origin-top rounded-b-[50%] bg-bg" />
    </div>
  );
}
