"use client";

import { useEffect, useRef } from "react";

const MIN_THUMB = 48;
const IDLE_MS = 1000;

/**
 * The page scrollbar, drawn over the content. The native bar sits in its own gutter, which shows white beside the
 * sky; this thumb floats over the page instead. It shows while the page scrolls or the pointer is near it, fades
 * when idle, and can be dragged. Keyboard, wheel and touch scrolling are the browser's own.
 */
export function ScrollThumb() {
  const thumb = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = thumb.current;
    if (!el) return;
    const root = document.documentElement;
    let idle = 0;
    let size = MIN_THUMB;
    let track = 0;

    const show = () => {
      el.dataset.active = "true";
      window.clearTimeout(idle);
      idle = window.setTimeout(() => {
        if (el.dataset.dragging !== "true") el.dataset.active = "false";
      }, IDLE_MS);
    };
    const place = () => {
      const view = window.innerHeight;
      const full = root.scrollHeight;
      size = Math.max(MIN_THUMB, (view * view) / full);
      track = view - size - 8;
      const range = Math.max(1, full - view);
      el.style.height = `${size}px`;
      el.style.transform = `translate3d(0, ${4 + (window.scrollY / range) * track}px, 0)`;
      el.hidden = full <= view;
    };
    const onScroll = () => {
      place();
      show();
    };

    let startY = 0;
    let startScroll = 0;
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.dataset.dragging = "true";
      startY = e.clientY;
      startScroll = window.scrollY;
      show();
    };
    const onMove = (e: PointerEvent) => {
      if (el.dataset.dragging !== "true") return;
      const range = root.scrollHeight - window.innerHeight;
      window.scrollTo(0, startScroll + ((e.clientY - startY) / Math.max(1, track)) * range);
    };
    const onUp = () => {
      el.dataset.dragging = "false";
      show();
    };

    place();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", place);
    const ro = new ResizeObserver(place);
    ro.observe(document.body);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerenter", show);
    return () => {
      window.clearTimeout(idle);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", place);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointerenter", show);
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-y-0 right-0 z-50 w-3 max-md:hidden">
      <div
        ref={thumb}
        data-active="false"
        className="pointer-events-auto absolute top-0 right-[3px] w-1.5 touch-none rounded-full bg-[rgba(23,23,26,0.32)] opacity-0 ring-1 ring-white/40 transition-[opacity,width] duration-200 hover:w-2 hover:bg-[rgba(23,23,26,0.5)] data-[active=true]:opacity-100 data-[dragging=true]:w-2 data-[dragging=true]:bg-[rgba(23,23,26,0.5)]"
      />
    </div>
  );
}
