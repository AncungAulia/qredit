import { ATTACKS, type Attack } from "@/config/attacks";
import { applicableCount, provenCount, type CheckResult } from "@/modules/proof/checks";

/** The attacks recorded against one business's vault. An attack with no slug belongs to the system as a whole. */
export const attacksFor = (slug: string, attacks: Attack[] = ATTACKS): Attack[] =>
  attacks.filter((a) => a.slug === slug);

/** "6 of 6" for the rules proven; the checks that do not apply now are left out of the total. */
export const rulesProvenText = (results: CheckResult[]): string =>
  `${provenCount(results)} of ${applicableCount(results)}`;
