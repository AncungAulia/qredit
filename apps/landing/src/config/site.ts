/** The web app the landing sends people to. */
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://app.qredit.fun").replace(/\/$/, "");

/** A path inside the web app. */
export const appUrl = (path = "/") => `${APP_URL}${path}`;

export const GITHUB_URL = "https://github.com/AncungAulia/qredit";
export const QORECHAIN_DOCS_URL = "https://docs.qorechain.io";

/** The Proof page of the app: every business's rules checked against its vault, and the attacks refused on chain. */
export const PROOF_URL = appUrl("/proof");

export type LandingBusiness = {
  slug: string;
  name: string;
  question: string;
  /** Price per report in fUSD, as sold by the live vault. */
  price: string;
  /** Sky behind the mascot (public/scenes). */
  scene: string;
  /** Mascot cut-out (public/agents). */
  mascot: string;
  /** Text tone that reads on the scene. */
  tone: "dark" | "light";
  /** Card gradient behind the text, matching the scene. */
  backdrop: string;
};

/** Qredit's own four agent businesses (engine/businesses.json). */
export const BUSINESSES: LandingBusiness[] = [
  {
    slug: "counterparty-check",
    name: "Counterparty Check",
    question: "Is it safe to pay this address?",
    price: "0.25 fUSD",
    scene: "/scenes/counterparty.webp",
    mascot: "counterparty",
    tone: "dark",
    backdrop: "linear-gradient(180deg, #e8f4fd 0%, #cfe7fa 100%)",
  },
  {
    slug: "sanctions-screen",
    name: "Sanctions Screen",
    question: "Is this address on a sanctions list?",
    price: "0.50 fUSD",
    scene: "/scenes/sanctions.webp",
    mascot: "sanctions",
    tone: "light",
    backdrop: "linear-gradient(180deg, #2f93df 0%, #66b5ef 100%)",
  },
  {
    slug: "due-diligence",
    name: "Due Diligence",
    question: "A cited risk report on a token or contract before you trade it.",
    price: "3.00 fUSD",
    scene: "/scenes/diligence.webp",
    mascot: "diligence",
    tone: "dark",
    backdrop: "linear-gradient(180deg, #c4dbef 0%, #f4d9cc 100%)",
  },
  {
    slug: "contract-auditor",
    name: "Contract Auditor",
    question: "ECDSA dependencies and post-quantum gaps in a contract.",
    price: "5.00 fUSD",
    scene: "/scenes/auditor.webp",
    mascot: "auditor",
    tone: "light",
    backdrop: "linear-gradient(180deg, #1f3a63 0%, #4a6f9f 100%)",
  },
];
