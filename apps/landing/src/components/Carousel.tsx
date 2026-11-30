"use client";

import { useEffect, useRef } from "react";
import { gsap, MOTION_OK, ScrollTrigger } from "@/lib/gsap";

/** Tiles exported from the design (CarouselSource): app moments that pass by under the hero. */
const TILES = [
  ["01-brand", "Qredit: credit the chain enforces"],
  ["02-bond", "Owner bond in every vault: 10 % of the loan target"],
  ["03-counterparty", "Counterparty Check, 0.25 fUSD per report"],
  ["04-raising", "Contract Auditor is raising toward a 100 fUSD target"],
  ["05-sanctions", "Sanctions Screen"],
  ["06-delivered", "Report delivered, sealed with ML-KEM-1024"],
  ["07-key", "Owner key: ML-DSA-87"],
  ["08-diligence", "Due Diligence, 3.00 fUSD per report"],
  ["09-share", "Lender share of a Sanctions Screen sale: 80 %"],
  ["10-auditor", "Contract Auditor, 5.00 fUSD per report"],
  ["11-proof", "8 of 8 attacks refused on the live vault"],
] as const;

const SPEED = 40; // px per second at rest
const MAX_BOOST = 900; // px per second added by a fast scroll

/**
 * A curved row of tiles that drifts on its own and speeds up with the scroll (scroll-velocity carousel). Each tile
 * turns away as it leaves the centre, so the row reads as the inside of a cylinder. With reduced motion it stands
 * still in its curve.
 */
export function Carousel() {
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = stage.current;
    const row = track.current;
    if (!box || !row) return;
    const tiles = Array.from(row.children) as HTMLElement[];
    let width = 0;
    let loop = 0;
    let centres: number[] = [];
    const measure = () => {
      width = box.clientWidth;
      loop = row.scrollWidth / 2;
      centres = tiles.map((t) => t.offsetLeft + t.offsetWidth / 2);
    };
    measure();
    let x = -loop / 2;
    let boost = 0;

    const draw = () => {
      row.style.transform = `translate3d(${x}px,0,0)`;
      const half = width / 2;
      tiles.forEach((t, i) => {
        const d = Math.max(-1.6, Math.min(1.6, (centres[i] + x - half) / half));
        t.style.transform = `translate3d(0, ${d * d * 26}px, ${-d * d * 140}px) rotateY(${-d * 26}deg)`;
      });
    };

    const ro = new ResizeObserver(() => {
      measure();
      draw();
    });
    ro.observe(box);
    draw();

    if (!window.matchMedia(MOTION_OK).matches) return () => ro.disconnect();

    const velocity = ScrollTrigger.create({
      onUpdate: (self) => {
        boost = Math.max(-MAX_BOOST, Math.min(MAX_BOOST, self.getVelocity() * 0.6));
      },
    });
    const tick = (_time: number, deltaMs: number) => {
      const dt = Math.min(deltaMs, 64) / 1000;
      // Scrolling down pushes the row on; scrolling up turns it back for a moment.
      x -= (SPEED + boost) * dt;
      boost *= 0.92;
      if (x <= -loop) x += loop;
      if (x > 0) x -= loop;
      draw();
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      velocity.kill();
      ro.disconnect();
    };
  }, []);

  // The row keeps 64 px below the tiles, and that strip fades to transparent, so the shadows never end in a hard line
  // where the hero meets the next section.
  return (
    <div
      ref={stage}
      className="relative w-full overflow-hidden [mask-image:linear-gradient(to_bottom,#000_calc(100%-64px),transparent)] [perspective:1100px]"
    >
      <div
        ref={track}
        aria-hidden
        className="flex w-max gap-4 pt-10 pb-16 will-change-transform [transform-style:preserve-3d] md:gap-5 md:pt-[clamp(12px,3vh,32px)] md:pb-16"
      >
        {[0, 1].map((copy) =>
          TILES.map(([file]) => (
            // eslint-disable-next-line @next/next/no-img-element -- fixed-size decorative tiles
            <img
              key={`${copy}-${file}`}
              src={`/tiles/${file}.webp`}
              alt=""
              width={260}
              height={320}
              draggable={false}
              className="aspect-[200/246] h-[184px] w-auto shrink-0 rounded-[18px] shadow-[0_18px_40px_-12px_rgba(11,42,74,0.35)] select-none md:h-[clamp(200px,34vh,246px)] md:rounded-[24px]"
            />
          )),
        )}
      </div>
      <ul className="sr-only" aria-label="Moments from the Qredit app">
        {TILES.map(([file, label]) => (
          <li key={file}>{label}</li>
        ))}
      </ul>
    </div>
  );
}
