"use client";

import Link from "next/link";
import { BusinessMark } from "@/components/shared/BusinessMark";
import { StateBadge } from "@/components/shared/StateBadge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shortAddress } from "@/lib/format";
import { isLoaded, useMarketQuery, type MarketRow } from "@/modules/market";
import { useProofQuery } from "@/modules/proof/api/useProofQuery";
import { resultsOf } from "@/modules/proof/checks";
import { attacksFor, rulesProvenText } from "@/modules/proof/lib/agentProof";

function Fact({ label, value }: { label: string; value: string | undefined }) {
  return (
    <div className="flex flex-1 flex-col gap-1 rounded-xl bg-surface-muted p-3">
      <span className="text-xs text-text-tertiary">{label}</span>
      {value === undefined ? (
        <span role="status" aria-busy="true">
          <span className="sr-only">Loading</span>
          <Skeleton className="h-6 w-14 rounded-md" />
        </span>
      ) : (
        <span className="text-lg font-medium text-text-primary tabular-nums">{value}</span>
      )}
    </div>
  );
}

/** Card/Agent in the design. The button is the only link, so no interactive element sits inside another. */
function AgentCard({ row }: { row: MarketRow }) {
  const { business } = row;
  const results = resultsOf(useProofQuery(business));
  return (
    <li className="flex flex-col gap-4 rounded-3xl bg-surface p-5 md:p-[22px]">
      <div className="flex items-center gap-3">
        <BusinessMark slug={business.slug} size={40} />
        <h3 className="min-w-0 flex-1 truncate text-base font-medium text-text-primary">{business.name}</h3>
        {isLoaded(row) && <StateBadge state={row.vault.state} />}
      </div>
      <div className="flex gap-3">
        <Fact label="Rules proven" value={results ? rulesProvenText(results) : undefined} />
        <Fact label="Refused attempts" value={String(attacksFor(business.slug).length)} />
      </div>
      <div className="mt-auto flex items-center justify-between gap-3">
        <span title={business.vault} className="font-mono text-[13px] text-text-tertiary">
          {shortAddress(business.vault)}
        </span>
        <Button
          variant="secondary"
          size="sm"
          className="pointer-coarse:min-h-11"
          render={<Link href={`/proof/${business.slug}`} />}
          nativeButton={false}
          role="link"
        >
          View proof
        </Button>
      </div>
    </li>
  );
}

/** One card per listed agent, each with its own proof. Nothing shows when the businesses could not be loaded; the claims below report that. */
export function AgentCards() {
  const rows = useMarketQuery().data;
  if (!rows)
    return (
      <div role="status" aria-busy="true" className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        <span className="sr-only">Loading</span>
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-44 rounded-3xl" />
        ))}
      </div>
    );
  return (
    <ul className="grid animate-in grid-cols-1 gap-3 duration-200 fade-in md:grid-cols-2 md:gap-4">
      {rows.map((row) => (
        <AgentCard key={row.business.slug} row={row} />
      ))}
    </ul>
  );
}
