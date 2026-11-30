"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { gsap, MOTION_OK, PANEL_EASE } from "@/lib/gsap";
import { INTRO_DONE, INTRO_LIFT } from "@/lib/intro";

const MARK = LOGO_ART.paths[0];

// The Corner Q inside the logo art (measured box 0..15.62 x 0.16..15.78) and its centre. The view box is a square
// around that centre, so the Q turns and is swept about the middle of its own box.
const CX = 7.81;
const CY = 7.97;
const HALF = 8.3;
const VIEW_BOX = `${CX - HALF} ${CY - HALF} ${HALF * 2} ${HALF * 2}`;
/**
 * The sweep works in a box 40 % larger on each side than the Q's: its hard corner reaches about 11 units from the
 * centre, past the Q's own box once the sweep frame is turned to start at the slit, and would only appear at the end.
 * The view box grows by the same factor, so the Q inside is drawn at the same size.
 */
const SWEEP_GROW = 1.4;
const SWEEP_HALF = HALF * SWEEP_GROW;
const SWEEP_VIEW_BOX = `${CX - SWEEP_HALF} ${CY - SWEEP_HALF} ${SWEEP_HALF * 2} ${SWEEP_HALF * 2}`;

/**
 * Where the sweep starts: the Q's slit, which runs from the counter to the hard corner at 45 degrees (about half past
 * 4 on a clock face). The sweep frame is turned back by this much, and the Q inside it forward again, so the sweep
 * starts at the lower side of the slit, goes round, and ends at its upper side; the seam between the halves then lies
 * inside the slit.
 */
const START = 45;

/** Narrowest sweep, in degrees, that is drawn. */
const MIN_SWEEP = 3;

/** How long the curtain takes to lift (the portfolio's panel takes 0.6 s; this one is a little calmer). */
const CURTAIN = 0.9;

/** Evensix's loader curve: a slow start and a soft landing (the exit plays the entrance backward). */
const TURN_IN = "cubic-bezier(0.56, 0, 0.46, 1)";

/** The plain Q, filling its box. */
function Q(props: ComponentProps<"svg">) {
  return (
    <svg viewBox={VIEW_BOX} {...props}>
      <path transform={MARK.transform} d={MARK.d} fillRule="evenodd" fill="currentColor" />
    </svg>
  );
}

/**
 * One half of the clock wipe. A static clip keeps it to its half of the box; inside, a half-box "window" turns about the
 * centre of the box and sweeps into that half, while the Q inside the window turns the other way, so the Q stays still
 * and only the edge of the sweep moves. Only transforms change, so the GPU runs it without repainting (an animated SVG
 * mask had stuttered on slower machines).
 * - "left": the window starts as the right half and sweeps the left half from 6 o'clock to 12.
 * - "right": the window starts as the left half and sweeps the right half from 12 o'clock to 6.
 */
function SweepHalf({ side }: { side: "left" | "right" }) {
  const left = side === "left";
  return (
    <div
      data-sweep-half={side}
      className="absolute inset-0"
      // The left half is clipped exactly at the centre line, so nothing of its window shows before the sweep starts.
      // The right half reaches half a pixel past it, under the finished left half, so no hairline shows between them.
      style={{ clipPath: left ? "inset(0 50% 0 0)" : "inset(0 0 0 calc(50% - 0.5px))" }}
    >
      <div
        data-sweep-window={side}
        className="absolute top-0 h-full w-1/2 overflow-hidden will-change-transform"
        style={left ? { left: "50%", transformOrigin: "0% 50%" } : { left: 0, transformOrigin: "100% 50%" }}
      >
        <div
          data-sweep-content={side}
          className="absolute top-0 h-full w-[200%] will-change-transform"
          style={{ left: left ? "-100%" : 0, transformOrigin: "50% 50%" }}
        >
          <Q viewBox={SWEEP_VIEW_BOX} className="h-full w-full" />
        </div>
      </div>
    </div>
  );
}

/**
 * The intro, after the Evensix loader: only the Corner Q, centred on the page white.
 * - In: the Q is revealed by a clock wipe that starts at the lower side of its slit and sweeps round clockwise to the
 *   upper side, while the whole mark turns from 60 degrees to rest and grows a little.
 * - A short hold on the plain logo shape.
 * - Out: the entrance played backward, a little quicker: the sweep winds back to 6 o'clock as the Q turns back.
 * - Then the cover lifts with a curved lower edge while the hero builds underneath (Hero listens for INTRO_LIFT).
 * Nothing fades. It plays on every load and cannot be skipped. With reduced motion the Q shows still, holds, and the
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

    const whole = q("[data-q-whole]");

    if (!window.matchMedia(MOTION_OK).matches) {
      const still = gsap
        .timeline()
        .set(whole, { autoAlpha: 1 })
        .call(lift, undefined, 1.1)
        .to(el, { autoAlpha: 0, duration: 0.3, ease: "none" }, 1.1)
        .call(done);
      return () => {
        still.kill();
      };
    }

    // The sweep angle, 0 to 360 degrees clockwise from 6 o'clock: the first half turns the left window, the second the
    // right one; each window's content turns back by the same amount so the Q itself stays put.
    const setLeft = gsap.quickSetter(q("[data-sweep-window=left]"), "rotate", "deg");
    const setLeftQ = gsap.quickSetter(q("[data-sweep-content=left]"), "rotate", "deg");
    const setRight = gsap.quickSetter(q("[data-sweep-window=right]"), "rotate", "deg");
    const setRightQ = gsap.quickSetter(q("[data-sweep-content=right]"), "rotate", "deg");
    const leftWindow = q("[data-sweep-window=left]")[0];
    const leftDone = q("[data-sweep-left-done]")[0];
    const rightHalf = q("[data-sweep-half=right]")[0];
    const sweepBox = q("[data-sweep]")[0];
    const angle = { a: 0 };
    // Which shape is on show: the sweep while the Q comes in or goes out, the plain logo during the hold.
    let showing: "sweep" | "whole" = "sweep";
    const draw = () => {
      const first = Math.min(angle.a, 180);
      const second = Math.max(angle.a - 180, 0);
      setLeft(first);
      setLeftQ(START - first);
      setRight(second);
      setRightQ(START - second);
      const swept = angle.a >= 180;
      // Inside the sweep, a part that is on show takes "inherit", never "visible": a child set to visible would show
      // even while the whole sweep is hidden (it did, as a hairline on the centre line before the curtain).
      leftWindow.style.visibility = swept ? "hidden" : "inherit";
      leftDone.style.visibility = swept ? "inherit" : "hidden";
      // The right half reaches half a pixel past the centre line, so it stays hidden until its own sweep begins.
      rightHalf.style.visibility = second > 0.01 ? "inherit" : "hidden";
      // This is the only place that shows or hides the sweep. A sweep narrower than a few degrees is not drawn at all:
      // it would read as a dark hairline (on a phone the Q is only 84 px wide), and at rest the windows' edges lie on
      // the centre line.
      sweepBox.style.visibility = showing === "sweep" && angle.a > MIN_SWEEP ? "visible" : "hidden";
    };
    draw();

    // The entrance, built once and never played on its own: the main timeline scrubs it forward to bring the Q in, and
    // backward to take it out.
    const enter = gsap.timeline({ paused: true });
    enter
      .fromTo(q("[data-q]"), { rotate: 60, scale: 0.86 }, { rotate: 0, scale: 1, duration: 0.85, ease: TURN_IN }, 0)
      // Quick off the mark and slowing to the end, so the thin first sliver passes at once; played backward on the way
      // out, the last sliver goes just as fast.
      .fromTo(angle, { a: 0 }, { a: 360, duration: 0.85, ease: "power2.out", onUpdate: draw }, 0);
    const IN = enter.duration();

    const tl = gsap.timeline({ paused: true });
    const show = (which: "sweep" | "whole") => {
      showing = which;
      gsap.set(whole, { autoAlpha: which === "whole" ? 1 : 0 });
      draw();
    };
    tl.add(enter.tweenFromTo(0, IN, { ease: "none" }), 0)
      // Whole: the plain logo shape takes over for the hold, so no edge of the halves is left.
      .call(show, ["whole"], IN)
      // Out: the sweep again, and the entrance played backward, a little quicker.
      .addLabel("out", IN + 0.5)
      .call(show, ["sweep"], "out")
      .add(enter.tweenFromTo(IN, 0, { duration: 0.7, ease: "none" }), "out")
      // Then the curtain: the cover lifts with a curved lower edge while the hero builds.
      .addLabel("lift", "out+=0.72")
      .call(lift, undefined, "lift")
      // As the portfolio's preloader: the panel slides up on its 0.76, 0, 0.24, 1 curve while the curved lower edge
      // stretches until 45 % of the way and draws back in, like a drop being pulled up.
      .to(el, { yPercent: -101, duration: CURTAIN, ease: PANEL_EASE }, "lift")
      .fromTo(q("[data-lip]"), { scaleY: 0 }, { scaleY: 1, duration: CURTAIN * 0.45, ease: "power1.inOut" }, "lift")
      .to(q("[data-lip]"), { scaleY: 0, duration: CURTAIN * 0.55, ease: "power1.inOut" }, `lift+=${CURTAIN * 0.45}`)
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
        <div data-q className="absolute inset-0 will-change-transform" style={{ transformOrigin: "50% 50%" }}>
          <div
            data-sweep
            className="invisible absolute"
            style={{ inset: `${(-(SWEEP_GROW - 1) / 2) * 100}%`, transform: `rotate(${-START}deg)` }}
          >
            <SweepHalf side="left" />
            {/* Once the left half is swept, a still left half of the Q takes its place: the turning window's edge
                would otherwise leave a hairline on the centre line while the right half is swept. */}
            <div
              data-sweep-left-done
              className="absolute inset-0 invisible"
              style={{ clipPath: "inset(0 calc(50% - 0.5px) 0 0)" }}
            >
              <Q viewBox={SWEEP_VIEW_BOX} className="h-full w-full" style={{ transform: `rotate(${START}deg)` }} />
            </div>
            <SweepHalf side="right" />
          </div>
          <Q className="absolute inset-0 h-full w-full opacity-0" data-q-whole />
        </div>
      </div>
      {/* The curved lower edge that stretches as the cover lifts, like a drop being pulled up. */}
      <div
        data-lip
        className="absolute inset-x-0 top-full h-[14vh] origin-top bg-bg"
        style={{ borderRadius: "0 0 50% 50% / 0 0 100% 100%" }}
      />
    </div>
  );
}
