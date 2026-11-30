"use client";

import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger, CustomEase);

/** The curtain curve of the portfolio's preloader panel (cubic-bezier 0.76, 0, 0.24, 1). */
export const PANEL_EASE = CustomEase.create("qredit-panel", "0.76,0,0.24,1");

/** Motion runs only when the visitor has not asked to reduce it. */
export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

export { gsap, ScrollTrigger };
