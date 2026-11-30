import { expect, test } from "vitest";
import { approach, curveAt, MAX_TILT, project, tileUnder, tiltTowards } from "@/lib/carousel";

test("the middle tile faces the viewer, and tiles turn away towards both sides", () => {
  expect(curveAt(0, 800)).toEqual({ y: 0, z: -0, turn: -0 });
  const right = curveAt(400, 800);
  const left = curveAt(-400, 800);
  expect(right.turn).toBeLessThan(0);
  expect(left.turn).toBe(-right.turn);
  expect(right.z).toBeLessThan(0);
  expect(left.z).toBe(right.z);
});

test("a tile that is further back is drawn closer to the middle of the stage", () => {
  expect(project(500, 800, 0)).toBe(500);
  expect(project(1500, 800, -140)).toBeLessThan(1500);
  expect(project(1500, 800, -140)).toBeGreaterThan(800);
});

test("the cursor picks the tile it is on, the nearest one where two overlap, and none in a gap", () => {
  const boxes = [
    { x: 100, y: 100, halfW: 50, halfH: 60 },
    { x: 190, y: 100, halfW: 50, halfH: 60 },
    { x: 400, y: 100, halfW: 50, halfH: 60 },
  ];
  expect(tileUnder({ x: 90, y: 120 }, boxes)).toBe(0);
  expect(tileUnder({ x: 148, y: 100 }, boxes)).toBe(1);
  expect(tileUnder({ x: 300, y: 100 }, boxes)).toBe(-1);
  expect(tileUnder({ x: 100, y: 200 }, boxes)).toBe(-1);
});

test("the side of the tile under the cursor rises towards the viewer, up to the largest tilt", () => {
  const box = { x: 100, y: 100, halfW: 50, halfH: 60 };
  expect(tiltTowards({ x: 100, y: 100 }, box)).toEqual({ x: 0, y: -0 });
  expect(tiltTowards({ x: 150, y: 100 }, box).y).toBe(-MAX_TILT);
  expect(tiltTowards({ x: 50, y: 100 }, box).y).toBe(MAX_TILT);
  expect(tiltTowards({ x: 100, y: 40 }, box).x).toBe(-MAX_TILT);
  expect(tiltTowards({ x: 100, y: 160 }, box).x).toBe(MAX_TILT);
  expect(tiltTowards({ x: 900, y: 900 }, box)).toEqual({ x: MAX_TILT, y: -MAX_TILT });
});

test("easing reaches the same place at any frame rate and settles on its target", () => {
  let fast = 0;
  for (let i = 0; i < 12; i++) fast = approach(fast, 10, 1 / 120);
  let slow = 0;
  for (let i = 0; i < 6; i++) slow = approach(slow, 10, 1 / 60);
  expect(fast).toBeCloseTo(slow, 6);
  expect(slow).toBeGreaterThan(0);
  expect(slow).toBeLessThan(10);
  expect(approach(0.0001, 0, 1 / 60)).toBe(0);
});
