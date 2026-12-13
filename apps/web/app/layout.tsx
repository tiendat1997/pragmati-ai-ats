import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pragmati TalentFlow AI-Native ATS — FDE Prototype",
  description: "Dual-pilot (Carbon Bank + Silico) AI ATS on a 60–75% shared core: async evidence-cited screening, guardrails, telemetry and per-tenant controls.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
