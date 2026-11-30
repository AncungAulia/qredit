"use client";

import { useEffect, useState } from "react";
import { LOGO_ART } from "@/config/wordmark";
import { appUrl, PROOF_URL } from "@/config/site";
import { LinkButton } from "@/components/LinkButton";
import { Wordmark } from "@/components/Wordmark";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "How it works", href: "#how" },
  { label: "Businesses", href: "#businesses" },
  { label: "Rules", href: "#rules" },
  { label: "Proof", href: PROOF_URL },
];

/** The bar turns solid this far before the hero's bottom passes under it. */
const SOLID_BEFORE_END = 120;

/**
 * The top bar, fixed to the viewport. Over the sky it is clear with white text; once the hero has scrolled away it
 * becomes a frosted bar with dark text, so it reads on the white sections (colour and height ease over 200 ms).
 * On a phone only the wordmark and Open app remain (no menu).
 */
export function Nav() {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const hero = document.getElementById("top");
      const end = hero ? hero.offsetTop + hero.offsetHeight : window.innerHeight;
      setSolid(window.scrollY > end - SOLID_BEFORE_END);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <header
      data-solid={solid || undefined}
      className={cn(
        "fixed inset-x-0 top-0 z-40 transition-[background-color,box-shadow,backdrop-filter] duration-200 ease-out",
        solid && "bg-white/75 shadow-[0_1px_0_rgba(23,23,26,0.06)] backdrop-blur-xl",
      )}
    >
      <nav
        aria-label="Main"
        className={cn(
          "mx-auto flex max-w-[1440px] items-center justify-between px-4 transition-[height] duration-200 ease-out md:px-8 xl:px-14",
          solid ? "h-[68px]" : "h-[84px] md:h-[100px]",
        )}
      >
        <a
          href="#top"
          className={cn("rounded-sm transition-colors duration-200", solid ? "text-text-primary" : "text-white")}
          aria-label="Qredit, back to the top"
        >
          <Wordmark art={LOGO_ART} className="h-[22px] w-auto" />
        </a>
        <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-9 md:flex">
          {LINKS.map((l) => (
            <li key={l.label}>
              <a
                href={l.href}
                className={cn(
                  "text-sm font-medium transition-colors duration-200",
                  solid ? "text-text-secondary hover:text-text-primary" : "text-white/90 hover:text-white",
                )}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <LinkButton href={appUrl()} className="h-10 px-4 text-sm md:h-11 md:px-5 md:text-[15px]">
          Open app
        </LinkButton>
      </nav>
    </header>
  );
}
