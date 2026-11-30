import { Businesses } from "@/components/Businesses";
import { Finale } from "@/components/Finale";
import { Hero } from "@/components/Hero";
import { HowItWorks } from "@/components/HowItWorks";
import { Nav } from "@/components/Nav";
import { Rules } from "@/components/Rules";
import { Statement } from "@/components/Statement";
import { WhyItHolds } from "@/components/WhyItHolds";

/** qredit.fun: the landing page (design: Landing in design/qredit.pen). */
export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Statement />
        <WhyItHolds />
        <HowItWorks />
        <Businesses />
        <Rules />
      </main>
      <Finale />
    </>
  );
}
