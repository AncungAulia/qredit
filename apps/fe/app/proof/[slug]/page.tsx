import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { ApiError } from "@/lib/apiClient";
import { isLiveVault } from "@/lib/schemas";
import { getBusiness } from "@/modules/market";
import { AgentProofPage } from "@/modules/proof";

type Props = { params: Promise<{ slug: string }> };

/** The business name, null when the slug matches no v2 business (a v1 vault has no v2 proof), undefined when the service could not be asked. */
const nameOf = cache(async (slug: string): Promise<string | null | undefined> => {
  try {
    const business = await getBusiness(slug);
    return isLiveVault(business) ? business.name : null;
  } catch (e) {
    return e instanceof ApiError && e.kind === "notFound" ? null : undefined;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = await nameOf((await params).slug);
  return { title: name ? `${name} proof` : "Proof" };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  if ((await nameOf(slug)) === null) notFound();
  return (
    <AppShell>
      <AgentProofPage slug={slug} />
    </AppShell>
  );
}
