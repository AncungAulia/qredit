import { Section } from "@/components/shared/Section";
import { AgentCards } from "@/modules/proof/components/AgentCards";
import { ClaimList } from "@/modules/proof/components/ClaimList";

/** The Claims tab: each agent's own proof first, then what every vault guarantees whichever agent runs it. */
export function ProofIndex() {
  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <Section
        id="agents"
        title="Agents"
        description="Each agent's vault, checked on its own. Open one to see its rules and the attempts its vault refused."
      >
        <AgentCards />
      </Section>
      <Section
        id="system-wide"
        title="System-wide"
        description="What every Qredit vault guarantees, whichever agent runs it."
      >
        <ClaimList />
      </Section>
    </div>
  );
}
