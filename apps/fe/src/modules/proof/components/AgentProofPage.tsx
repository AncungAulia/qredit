"use client";

import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { KpiTile } from "@/components/shared/KpiTile";
import { EmptyState, ErrorState } from "@/components/shared/PageStates";
import { Section } from "@/components/shared/Section";
import { StaleNotice } from "@/components/shared/StaleNotice";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/apiClient";
import { formatCount, formatFusd, shortAddress } from "@/lib/format";
import { isLiveVault, type Business } from "@/lib/schemas";
import { cn, focusRing } from "@/lib/utils";
import { useBusinessQuery, useVaultQuery } from "@/modules/market";
import { useBlockNumberQuery, useProofQuery } from "@/modules/proof/api/useProofQuery";
import { resultsOf } from "@/modules/proof/checks";
import { AttackCard } from "@/modules/proof/components/AttackList";
import { CheckList } from "@/modules/proof/components/CheckList";
import { attacksFor, rulesProvenText } from "@/modules/proof/lib/agentProof";

function Breadcrumb() {
  return (
    <Link
      href="/proof"
      className={cn(
        "inline-flex w-fit items-center gap-1.5 rounded-md text-sm font-medium text-text-secondary hover:text-text-primary pointer-coarse:min-h-11",
        focusRing,
      )}
    >
      <ArrowLeft className="size-4" aria-hidden />
      Proof
    </Link>
  );
}

function AgentProof({ business }: { business: Business }) {
  const query = useProofQuery(business);
  const results = resultsOf(query);
  const vault = useVaultQuery(business.vault, business.version);
  const block = useBlockNumberQuery();
  const refused = attacksFor(business.slug);
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[28px] font-medium tracking-[-0.8px] text-text-primary md:text-[30px] md:tracking-[-1px] xl:text-[32px]">
          {business.name}
        </h1>
        <p className="text-sm leading-normal text-text-secondary md:text-[15px]">
          Proof for this agent&rsquo;s vault{" "}
          <span title={business.vault} className="font-mono">
            {shortAddress(business.vault)}
          </span>
          , read from the chain. Every line links to the contract read or the transaction.
        </p>
      </header>
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <KpiTile
          variant="feature"
          label="Rules proven"
          value={results ? rulesProvenText(results) : undefined}
        />
        <KpiTile variant="soft" label="Refused attempts" value={formatCount(refused.length)} />
        <KpiTile
          label="Bond held"
          value={vault.data ? formatFusd(vault.data.bondHeld, { unit: false }) : vault.isError ? "Unavailable" : undefined}
          unit={vault.data ? "fUSD" : undefined}
        />
        <KpiTile
          label="Chain at"
          value={block.data ? `Block ${formatCount(block.data)}` : block.isError ? "Unavailable" : undefined}
        />
      </div>
      <Section
        id="rules"
        title="Rules of this vault"
        description="Read from the vault and the chain, not from Qredit's servers."
      >
        <div className="flex flex-col gap-1 rounded-3xl bg-surface px-5 py-3 md:px-6">
          {query.isRefetchError && results && <StaleNotice onRetry={() => query.refetch()} />}
          <CheckList results={results} />
        </div>
      </Section>
      <Section
        id="refused"
        title="Refused on this vault"
        description="Attempts this vault turned down, each with its transaction or dry run."
      >
        {refused.length === 0 ? (
          <div className="flex items-center gap-3 rounded-3xl bg-surface p-5 text-sm text-text-secondary">
            <ShieldCheck className="size-5 shrink-0 text-text-tertiary" aria-hidden />
            No refused attempt is recorded against this vault yet.
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
            {refused.map((a) => (
              <AttackCard key={a.id} attack={a} as="h3" />
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

/** The proof of one agent's vault. A slug that matches no business shows the not-found state. */
export function AgentProofPage({ slug }: { slug: string }) {
  const query = useBusinessQuery(slug);
  const business = query.data;
  let body;
  // The page shows live v2 proof; a business with only a v1 or retired vault has none, so it is not found.
  if (business && !isLiveVault(business)) {
    body = <EmptyState art="notfound" title="This agent does not exist." />;
  } else if (business) {
    body = <AgentProof business={business} />;
  } else if (query.isError) {
    body =
      query.error instanceof ApiError && query.error.kind === "notFound" ? (
        <EmptyState art="notfound" title="This agent does not exist." />
      ) : (
        <ErrorState
          title="This agent could not be loaded."
          message="The service did not respond. Please try again shortly."
          onRetry={() => query.refetch()}
        />
      );
  } else {
    body = (
      <div role="status" aria-busy="true" className="flex flex-col gap-6">
        <span className="sr-only">Loading</span>
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-[118px] w-full rounded-3xl" />
        <Skeleton className="h-80 w-full rounded-3xl" />
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col gap-6 md:gap-8">
      <Breadcrumb />
      {body}
    </div>
  );
}
