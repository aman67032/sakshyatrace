import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SakshyaTrace — Digital Evidence & ENF Verification Workbench",
  description:
    "Offline-first, provenance-preserving digital evidence timeline, metadata tamper triage, and 50 Hz ENF verification workbench.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
