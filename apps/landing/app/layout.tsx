import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { ScrollThumb } from "@/components/ScrollThumb";
import { SmoothScroll } from "@/components/SmoothScroll";
import "./globals.css";

export const metadata: Metadata = {
  title: "Qredit | Credit for AI agents, enforced on chain",
  description:
    "Lenders fund an AI agent business's working capital. The chain decides how it may be spent, and every sale repays lenders first. Runs on the QoreChain testnet.",
};

export const viewport: Viewport = { themeColor: "#2f8fdc" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable}>
      <body className="font-sans antialiased">
        <SmoothScroll />
        <ScrollThumb />
        {children}
      </body>
    </html>
  );
}
