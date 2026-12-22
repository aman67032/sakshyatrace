import type { Metadata } from "next";
import { SakshyaParallaxStory } from "@/components/SakshyaParallaxStory";

export const metadata: Metadata = {
  title: "About SakshyaTrace — Local-First Forensic Evidence Triage",
  description:
    "How SakshyaTrace cross-checks UPI receipts, chat exports, bank CSVs, and 50 Hz ENF audio traces with SHA-256 source linkage.",
};

export default function StoryPage() {
  return <SakshyaParallaxStory />;
}
