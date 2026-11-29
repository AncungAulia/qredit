import { ListSkeleton } from "@/components/shared/PageStates";
import { CHECK_IDS, type CheckResult } from "@/modules/proof/checks";
import { CheckRow } from "@/modules/proof/components/CheckRow";

/** The live checks of one vault as a flat list; a skeleton while they run. */
export function CheckList({ results }: { results?: CheckResult[] }) {
  return results ? (
    <ul className="animate-in duration-200 fade-in">
      {results.map((r) => (
        <CheckRow key={r.id} result={r} />
      ))}
    </ul>
  ) : (
    <ListSkeleton rows={CHECK_IDS.length} rowClassName="h-14 rounded-2xl" />
  );
}
