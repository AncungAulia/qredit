"use client";

import { KpiTile } from "@/components/shared/KpiTile";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/shared/PageStates";
import { StaleNotice } from "@/components/shared/StaleNotice";
import { formatCount } from "@/lib/format";
import type { Business } from "@/lib/schemas";
import { useMarketQuery } from "@/modules/market";
import { useProofQueries } from "@/modules/proof/api/useProofQuery";
import { applicableCount, provenCount, resultsOf } from "@/modules/proof/checks";
import { BusinessClaims } from "@/modules/proof/components/BusinessClaims";

function Claims({ businesses }: { businesses: Business[] }) {
  const queries = useProofQueries(businesses);
  const all = queries.map(resultsOf);
  const settled = all.every((r) => r !== undefined);
  const proven = all.reduce((n, r) => n + (r ? provenCount(r) : 0), 0);
  const total = all.reduce((n, r) => n + (r ? applicableCount(r) : 0), 0);

  return (
    <div className="flex animate-in flex-col gap-4 duration-200 fade-in md:gap-6">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        <KpiTile
          variant="feature"
          label="Claims proven"
          value={settled ? formatCount(proven) : undefined}
          unit={settled ? `of ${formatCount(total)}` : undefined}
        />
        <KpiTile variant="soft" label="Businesses checked" value={formatCount(businesses.length)} />
      </div>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        {businesses.map((b, i) => (
          <BusinessClaims
            key={b.slug}
            business={b}
            results={all[i]}
            onRetry={queries[i].isRefetchError ? () => queries[i].refetch() : undefined}
          />
        ))}
      </div>
    </div>
  );
}

/** Every business with its six live checks. The business list is the Market query, so both pages share one load. */
export function ClaimList() {
  const market = useMarketQuery();
  const rows = market.data;

  if (market.isError && !rows) {
    return (
      <ErrorState
        onRetry={() => market.refetch()}
        title="The businesses could not be loaded."
        message="The service did not respond. Please try again shortly."
      />
    );
  }
  if (!rows) return <ListSkeleton rows={4} rowClassName="h-72" />;
  if (rows.length === 0) return <EmptyState art="search" title="No businesses are listed yet." />;
  return (
    <div className="flex flex-col gap-4">
      {market.isRefetchError && <StaleNotice onRetry={() => market.refetch()} />}
      <Claims businesses={rows.map((r) => r.business)} />
    </div>
  );
}
