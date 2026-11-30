import { afterEach, expect, test, vi } from "vitest";
import { HEAD_SCRIPT, INTRO_DONE, INTRO_LIFT, INTRO_SEEN_KEY, whenIntro } from "@/lib/intro";

afterEach(() => {
  delete document.documentElement.dataset.intro;
  sessionStorage.clear();
});

const runHeadScript = () => new Function(HEAD_SCRIPT)();

test("the intro plays on a first visit and is skipped once seen in this session", () => {
  runHeadScript();
  expect(document.documentElement.dataset.intro).toBe("play");
  sessionStorage.setItem(INTRO_SEEN_KEY, "1");
  runHeadScript();
  expect(document.documentElement.dataset.intro).toBe("skip");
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
