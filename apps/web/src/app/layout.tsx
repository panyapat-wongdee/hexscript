import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "HexScript",
    template: "%s | HexScript",
  },
  description:
    "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
  openGraph: {
    title: "HexScript — Programmable Hexagonal Strategy",
    description:
      "Write HexScript construction plans, duel AI or 2P opponents under Fog of War, solve 10 tactical puzzles, and review match replays.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "HexScript",
    description:
      "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
