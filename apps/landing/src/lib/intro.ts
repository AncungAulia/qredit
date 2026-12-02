/**
 * The intro's state lives on <html data-intro>, set before the first paint by HEAD_SCRIPT:
 * - "play": the intro runs (on every load of the home page; it cannot be skipped);
 * - "lift": the cover is lifting and the hero builds under it;
 * - "done": no cover; the page is free to scroll. Any other address (the not-found page) starts here
 *   ("skip" only if the script could not run).
 * Every load starts at the hero: the browser does not restore the scroll position and a "#…" is ignored.
 */
export const INTRO_LIFT = "qredit:intro-lift";
export const INTRO_DONE = "qredit:intro-done";

/** Runs in <head> before the body paints, so the cover is there from the first frame or not at all. */
export const HEAD_SCRIPT = `(function(){var d=document.documentElement;d.dataset.intro=location.pathname==="/"?"play":"done";try{if("scrollRestoration" in history)history.scrollRestoration="manual";if(location.hash)history.replaceState(history.state,"",location.pathname+location.search);}catch(e){}})();`;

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
