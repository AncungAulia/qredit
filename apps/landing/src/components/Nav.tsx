import { LOGO_ART } from "@/config/wordmark";
import { appUrl, PROOF_URL } from "@/config/site";
import { LinkButton } from "@/components/LinkButton";
import { Wordmark } from "@/components/Wordmark";

const LINKS = [
  { label: "How it works", href: "#how" },
  { label: "Businesses", href: "#businesses" },
  { label: "Rules", href: "#rules" },
  { label: "Proof", href: PROOF_URL },
];

/** The top bar over the hero. On a phone only the wordmark and Open app remain (no menu). */
export function Nav() {
  return (
    <header className="absolute inset-x-0 top-0 z-20">
      <nav aria-label="Main" className="mx-auto flex h-[100px] max-w-[1440px] items-center justify-between px-4 md:px-8 xl:px-14">
        <a href="#top" data-hero-nav className="rounded-sm text-white" aria-label="Qredit, back to the top">
          <Wordmark art={LOGO_ART} className="h-[22px] w-auto" />
        </a>
        <ul className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-9 md:flex">
          {LINKS.map((l) => (
            <li key={l.label} data-hero-nav>
              <a href={l.href} className="text-sm font-medium text-white/90 transition-colors hover:text-white">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <LinkButton href={appUrl()} data-hero-nav className="h-10 px-4 text-sm md:h-11 md:px-5 md:text-[15px]">
          Open app
        </LinkButton>
      </nav>
    </header>
  );
}
