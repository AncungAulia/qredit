import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/LinkButton";
import { Wordmark } from "@/components/Wordmark";
import { appUrl } from "@/config/site";
import { HERO_SKY } from "@/config/sky";
import { LOGO_ART } from "@/config/wordmark";

export const metadata: Metadata = { title: "Page not found | Qredit" };

/**
 * Any unknown address on the landing ("Landing · Page not found" in the design): one screen on the hero sky that says
 * plainly the page does not exist and leads back to the home page. No intro (HEAD_SCRIPT plays it on "/" only) and no
 * motion. The large 404 is decoration; the h1 carries the message. Copy matches the not-found page of the web app.
 */
export default function NotFound() {
  return (
    <main
      className="flex min-h-svh flex-col items-center bg-cover bg-top px-4 md:px-8 xl:px-14"
      style={{ backgroundImage: HERO_SKY }}
    >
      <header className="mt-[18px] flex h-16 w-full max-w-[1328px] items-center justify-between">
        <Link href="/" className="rounded-sm text-white" aria-label="Qredit, home page">
          <Wordmark art={LOGO_ART} className="h-[22px] w-auto" />
        </Link>
        <LinkButton href={appUrl()} className="h-10 px-4 text-sm md:h-11 md:px-5 md:text-[15px]">
          Open app
        </LinkButton>
      </header>
      <div className="flex flex-1 flex-col items-center justify-center pb-[12svh] text-center text-[#fafaf9]">
        <p
          aria-hidden
          className="text-[120px] leading-none font-semibold tracking-[-4.5px] [text-shadow:0_4px_32px_rgba(11,42,74,0.2)] md:text-[176px] md:tracking-[-7px] xl:text-[200px] xl:tracking-[-8px]"
        >
          404
        </p>
        <h1 className="mt-4 text-[28px] leading-[1.08] font-semibold tracking-[-0.8px] md:text-[48px] md:tracking-[-1.5px] xl:text-[52px] xl:tracking-[-1.6px]">
          This page does not exist.
        </h1>
        <p className="mt-4 text-base leading-normal text-white/90 md:text-lg">
          The link may be wrong,
          <br className="md:hidden" /> or the page has moved.
        </p>
        <LinkButton href="/" className="mt-7">
          Go to the home page
        </LinkButton>
      </div>
    </main>
  );
}
