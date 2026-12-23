"use client";

import React from "react";
import Link from "next/link";
import { Activity, ArrowRight, Radio, Scissors } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

export function HomeEnfSection() {
  const { locale } = useLanguage();
  const isHi = locale === "hi";

  return (
    <section
      id="enf-proof"
      aria-labelledby="enf-proof-heading"
      className="w-full border-t border-[#BFD3E6] bg-[#ECE8DF] py-16 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0B1F3B]">
              <Radio className="h-3.5 w-3.5 text-[#0f766e]" />
              {isHi ? "भारतीय 50 Hz पावर-ग्रिड ENF प्रमाण" : "REAL INDIAN 50 Hz POWER-GRID ENF PROOF"}
            </div>
            <h2
              id="enf-proof-heading"
              className="mt-3 text-2xl font-bold tracking-tight text-[#0B1F3B] sm:text-3xl"
            >
              {isHi
                ? "बिना मेटाडेटा के समय की पुष्टि और ऑडियो/वीडियो कट की पहचान"
                : "Timestamp Recovery & Cut Detection Without Metadata"}
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#223854] sm:text-base">
              {isHi
                ? "हमने 3 भारतीय स्मार्टफ़ोन से 105.75 मिनट का 50 Hz ग्रिड संदर्भ तैयार किया है। किसी भी ऑडियो या वीडियो को अपलोड करें—सिस्टम तुरंत बताएगा कि वह कब रिकॉर्ड हुआ और यदि कहीं कट या एडिट है, तो ग्राफ़ पर उस हिस्से को लाल रंग में हाइलाइट करेगा।"
                : "We collapsed 105.75 minutes of real Indian 50 Hz national grid recordings across independent smartphones (r = 0.9671 overlap) and blindly recovered unseen Phone 3 timestamps down to 0s–1s error. Upload any clip in our ENF Lab to match its timestamp and highlight sudden frequency cuts directly on the graph."}
            </p>
          </div>

          <Link
            href="/enf-lab"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-sm font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B]"
          >
            <Activity className="h-4 w-4" />
            <span>{isHi ? "50 Hz ENF लैब खोलें और फ़ाइल मिलाएं" : "Open 50 Hz ENF Lab & Match File"}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Key Measured Numbers */}
        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
            <div className="font-mono text-xl font-bold text-[#0B1F3B] tabular-nums">105.75 min</div>
            <div className="mt-0.5 text-xs text-[#455972]">Collapsed Indian 50 Hz Reference</div>
          </div>
          <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
            <div className="font-mono text-xl font-bold text-[#0f766e] tabular-nums">r = 0.9671</div>
            <div className="mt-0.5 text-xs text-[#455972]">65.85-Min 2-Phone Overlap Lock</div>
          </div>
          <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
            <div className="font-mono text-xl font-bold text-[#0B1F3B] tabular-nums">r = 0.9970</div>
            <div className="mt-0.5 text-xs text-[#455972]">Blind Phone 3 Recovery (0s / -1s)</div>
          </div>
          <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
            <div className="flex items-center gap-1.5 font-mono text-xl font-bold text-[#991b1b] tabular-nums">
              <Scissors className="h-4 w-4" />
              Cut Highlight
            </div>
            <div className="mt-0.5 text-xs text-[#455972]">Exact Second &amp; Δf Hz Jump Map</div>
          </div>
        </div>

        {/* Two Real Proof Charts Side-by-Side */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Link
            href="/enf-lab"
            className="group overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] transition-colors hover:border-[#0B1F3B]"
          >
            <div className="bg-[#FFFFFF] p-3">
              <img
                src="/enf/india_enf_collapse_chart.png"
                alt="Indian 50 Hz national grid two-phone overlap and 105.75-minute collapsed reference chart"
                className="h-auto w-full rounded border border-[#E5EEF6] transition-transform duration-300 group-hover:scale-[1.01]"
              />
            </div>
            <div className="border-t border-[#BFD3E6] px-4 py-3">
              <div className="text-sm font-bold text-[#0B1F3B]">
                Two-Phone Overlap &amp; Multi-Harmonic (100 / 200 Hz) Collapse
              </div>
              <p className="mt-0.5 text-xs text-[#455972]">
                Shows identical Indian grid drift across Android 14 &amp; NARZO 70x 5G and why 100/200 Hz harmonics carry
                17–29 dB SNR on phone mics.
              </p>
            </div>
          </Link>

          <Link
            href="/enf-lab"
            className="group overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] transition-colors hover:border-[#0B1F3B]"
          >
            <div className="bg-[#FFFFFF] p-3">
              <img
                src="/enf/india_3phone_jury_proof.png"
                alt="3-phone live Indian 50 Hz grid proof showing blind timestamp recovery on unseen Phone 3 clips"
                className="h-auto w-full rounded border border-[#E5EEF6] transition-transform duration-300 group-hover:scale-[1.01]"
              />
            </div>
            <div className="border-t border-[#BFD3E6] px-4 py-3">
              <div className="text-sm font-bold text-[#0B1F3B]">
                3-Phone Blind Recovery — Zero Metadata Used for Phone 3
              </div>
              <p className="mt-0.5 text-xs text-[#455972]">
                Unseen Phone 3 clips matched blindly at 15:56:11 IST (r = 0.8618, 0 s error) and 16:14:22 IST (r =
                0.9970, -1 s error).
              </p>
            </div>
          </Link>
        </div>
      </div>
    </section>
  );
}
