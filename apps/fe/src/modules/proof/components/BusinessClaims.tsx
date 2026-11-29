import { BusinessMark } from "@/components/shared/BusinessMark";
import { ListSkeleton } from "@/components/shared/PageStates";
import { StaleNotice } from "@/components/shared/StaleNotice";
import type { Business } from "@/lib/schemas";
import { CHECK_IDS, type CheckResult } from "@/modules/proof/checks";
import { CheckRow } from "@/modules/proof/components/CheckRow";
import { ProvenCount } from "@/modules/proof/components/ProvenCount";

/** One business's claim group: its six live checks, each with what the chain showed. */
export function BusinessClaims({
  business,
  results,
  onRetry,
}: {
  business: Business;
  results?: CheckResult[];
  /** Set when the latest refresh failed and `results` are from an earlier run. */
  onRetry?: () => void;
}) {
  return (
    <section
      aria-labelledby={`claims-${business.slug}`}
      className="flex flex-col gap-1 rounded-3xl bg-surface p-5 md:p-6"
    >
      <div className="flex items-center gap-3 pb-2">
        <BusinessMark slug={business.slug} size={40} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id={`claims-${business.slug}`} className="text-base font-medium text-text-primary">
            {business.name}
          </h2>
          <p className="truncate text-[13px] text-text-secondary">{business.tagline}</p>
        </div>
        {results && <ProvenCount results={results} />}
      </div>
      {results && onRetry && <StaleNotice onRetry={onRetry} />}
      {results ? (
        <ul className="animate-in duration-200 fade-in">
          {results.map((r) => (
            <CheckRow key={r.id} result={r} />
          ))}
        </ul>
      ) : (
        <ListSkeleton rows={CHECK_IDS.length} rowClassName="h-14 rounded-2xl" />
      )}
    </section>
  );
}
