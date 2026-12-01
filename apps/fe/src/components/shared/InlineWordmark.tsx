import { INLINE_ART } from "@/config/wordmark";
import { Wordmark } from "./Wordmark";

/**
 * Wordmark at text size for mentions of Qredit inside a sentence. The tail of the Q is the lowest part of the art, so
 * the art is moved down by that part (1.25 of 12.0862, at 0.8em) to put the letters on the baseline.
 */
export function InlineWordmark() {
  return <Wordmark art={INLINE_ART} className="inline-block h-[0.8em] w-auto align-[-0.083em]" />;
}
