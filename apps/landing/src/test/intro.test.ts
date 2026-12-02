import { afterEach, expect, test, vi } from "vitest";
import { HEAD_SCRIPT, INTRO_DONE, INTRO_LIFT, whenIntro } from "@/lib/intro";

afterEach(() => {
  delete document.documentElement.dataset.intro;
  history.replaceState(null, "", "/");
});

const runHeadScript = () => new Function(HEAD_SCRIPT)();

test("the intro plays on every load, starts at the hero and ignores a section link", () => {
  runHeadScript();
  expect(document.documentElement.dataset.intro).toBe("play");
  runHeadScript();
  expect(document.documentElement.dataset.intro).toBe("play");
  history.replaceState(null, "", "/#rules");
  runHeadScript();
  expect(window.location.hash).toBe("");
});

test("any other address, such as the not-found page, has no intro", () => {
  history.replaceState(null, "", "/missing-page");
  runHeadScript();
  expect(document.documentElement.dataset.intro).toBe("done");
});

test("the hero waits for the cover to lift, and the page for the intro to end", () => {
  document.documentElement.dataset.intro = "play";
  const hero = vi.fn();
  const page = vi.fn();
  whenIntro("lift", hero);
  whenIntro("done", page);
  expect(hero).not.toHaveBeenCalled();
  window.dispatchEvent(new Event(INTRO_LIFT));
  expect(hero).toHaveBeenCalledOnce();
  expect(page).not.toHaveBeenCalled();
  window.dispatchEvent(new Event(INTRO_DONE));
  expect(page).toHaveBeenCalledOnce();
});

test("without an intro everything runs at once", () => {
  document.documentElement.dataset.intro = "skip";
  const run = vi.fn();
  whenIntro("lift", run);
  whenIntro("done", run);
  expect(run).toHaveBeenCalledTimes(2);
});
