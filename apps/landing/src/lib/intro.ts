/**
 * The intro's state lives on <html data-intro>, set before the first paint by HEAD_SCRIPT:
 * - "play": the intro runs (a first visit in this browser session, no "#…" link, motion allowed);
 * - "lift": the cover is lifting and the hero builds under it;
 * - "skip" / "done": no cover; the page is free to scroll.
 */
export const INTRO_SEEN_KEY = "qredit:intro-seen";
export const INTRO_LIFT = "qredit:intro-lift";
export const INTRO_DONE = "qredit:intro-done";

/** Runs in <head> before the body paints, so the cover is there from the first frame or not at all. */
export const HEAD_SCRIPT = `(function(){var d=document.documentElement;try{var skip=sessionStorage.getItem("${INTRO_SEEN_KEY}")||location.hash||matchMedia("(prefers-reduced-motion: reduce)").matches;d.dataset.intro=skip?"skip":"play";if(!skip&&"scrollRestoration" in history)history.scrollRestoration="manual";}catch(e){d.dataset.intro="skip";}})();`;

type Stage = "lift" | "done";

/** Calls `run` once the intro reaches `stage` (at once when it is skipped or already past it). Returns a cleanup. */
export function whenIntro(stage: Stage, run: () => void): () => void {
  const state = document.documentElement.dataset.intro;
  const reached = state === "skip" || state === "done" || (stage === "lift" && state === "lift") || state === undefined;
  if (reached) {
    run();
    return () => {};
  }
  const name = stage === "lift" ? INTRO_LIFT : INTRO_DONE;
  const on = () => run();
  window.addEventListener(name, on, { once: true });
  return () => window.removeEventListener(name, on);
}
