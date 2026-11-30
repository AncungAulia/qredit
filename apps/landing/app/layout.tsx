import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { Intro } from "@/components/Intro";
import { ScrollThumb } from "@/components/ScrollThumb";
import { SmoothScroll } from "@/components/SmoothScroll";
import { HEAD_SCRIPT } from "@/lib/intro";
import "./globals.css";

export const metadata: Metadata = {
  title: "Qredit | Credit for AI agents, enforced on chain",
  description:
    "Lenders fund an AI agent business's working capital. The chain decides how it may be spent, and every sale repays lenders first. Runs on the QoreChain testnet.",
};

export const viewport: Viewport = { themeColor: "#2f8fdc" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The head script sets data-intro on <html> before hydration, so React is told not to compare it.
    <html lang="en" className={GeistSans.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <Intro />
        <SmoothScroll />
        <ScrollThumb />
        {children}
      </body>
    </html>
  );
}
