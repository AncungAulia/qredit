/** The geometry of the hero carousel: its curve, and the tilt of the tile under the cursor. */

export type Point = { x: number; y: number };
/** A tile as it is drawn on the stage: its centre and half its size. */
export type Box = Point & { halfW: number; halfH: number };

/** The perspective of the stage in px; must match the class on the stage. */
export const PERSPECTIVE = 1100;
/** The largest tilt of a tile, in degrees. */
export const MAX_TILT = 12;
/** How far the tile under the cursor comes forward, in px. */
export const LIFT = 36;
/** The speed of the row while a tile is under the cursor, so that the tile can be followed. */
export const HOVER_SPEED = 0.15;

const EASE_RATE = 10; // per second: most of the way in about 0.2 s
const SETTLED = 0.001;

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

/** Where a tile sits on the curve, by the distance of its centre from the middle of the stage. */
export function curveAt(offset: number, half: number) {
  const d = clamp(offset / half, 1.6);
  return { y: d * d * 26, z: -d * d * 140, turn: -d * 26 };
}

/** Where the perspective draws a coordinate of depth `z`; `middle` is the vanishing point. */
export const project = (v: number, middle: number, z: number) =>
  middle + ((v - middle) * PERSPECTIVE) / (PERSPECTIVE - z);

/** The tile under the cursor, or -1. Neighbours overlap at the sides, so the nearest centre wins. */
export function tileUnder(p: Point, boxes: readonly Box[]): number {
  let found = -1;
  let nearest = Infinity;
  boxes.forEach((b, i) => {
    const dx = Math.abs(p.x - b.x);
    if (dx > b.halfW || Math.abs(p.y - b.y) > b.halfH || dx >= nearest) return;
    nearest = dx;
    found = i;
  });
  return found;
}

/** The rotation about each axis, in degrees, that raises the side of the tile under the cursor. */
export function tiltTowards(p: Point, b: Box): Point {
  return {
    x: clamp((p.y - b.y) / b.halfH, 1) * MAX_TILT,
    y: -clamp((p.x - b.x) / b.halfW, 1) * MAX_TILT,
  };
}

/** Moves a value towards its target; the pace does not depend on the frame rate. */
export function approach(value: number, target: number, seconds: number): number {
  const next = target + (value - target) * Math.exp(-EASE_RATE * seconds);
  return Math.abs(next - target) < SETTLED ? target : next;
}
