"use client";

import React from "react";
import Link from "next/link";
import { ScanFolderIcon } from "@/components/ScanFolderIcon";
import { HomeEnfSection } from "@/components/HomeEnfSection";
import { HomeAboutSection } from "@/components/HomeAboutSection";
import { useLanguage } from "@/lib/i18n";

export function TwoDoorHome() {
  const { locale } = useLanguage();
  const isHi = locale === "hi";

  return (
    <div className="flex w-full flex-1 flex-col">
      <div className="relative flex min-h-[100svh] w-full flex-col justify-center overflow-hidden">
      {/* Subtle looping background video (muted, cropped, reduced-motion safe) */}
      <video
        autoPlay
        loop
        muted
        playsInline
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 motion-reduce:hidden"
        src="/hero-bg.mp4"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[#F4F1EA]/70"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-10 text-center sm:mb-12">
          <h1 className="text-3xl font-bold tracking-tight text-[#0B1F3B] sm:text-4xl">
            {isHi
              ? "चुनें कि आप फ़ाइल की जांच कैसे करना चाहते हैं"
              : "Choose how you want to check a file"}
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-[#223854] sm:text-base">
            {isHi
              ? "ब्राउज़र में फ़ाइल जांचें, या आधिकारिक केस की समीक्षा के लिए साइन इन करें।"
              : "Inspect a file in your browser, or sign in to review an official investigation case."}
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-12 md:grid-cols-2 md:gap-16">
          {/* Door 1: Citizen — Scan & Verify */}
          <Link
            href="/verify"
            aria-label={isHi ? "स्कैन और सत्यापन खोलें" : "Open Scan & Verify"}
            className="group flex flex-col items-center text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#16a34a]"
          >
            <span className="inline-flex items-center justify-center transition-transform duration-200 group-hover:scale-[1.04] group-active:scale-[0.98] motion-reduce:transform-none">
              <ScanFolderIcon variant="citizen" className="h-52 w-52 sm:h-64 sm:w-64" />
            </span>

            <h2 className="mt-4 text-xl font-bold tracking-tight text-[#0B1F3B] sm:text-2xl">
              {isHi ? "स्कैन और सत्यापन" : "Scan & Verify"}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "फ़ोटो, PDF, चैट, ऑडियो क्लिप या वीडियो में छेड़छाड़ के संकेत जांचें। फ़ाइलें इसी डिवाइस पर रहती हैं।"
                : "Check a photo, PDF, chat export, audio clip, or video for signs of editing. Files stay on this device."}
            </p>
          </Link>

          {/* Door 2: Police — Investigate Evidence */}
          <Link
            href="/workbench"
            aria-label={isHi ? "साक्ष्य जांच खोलें" : "Open Investigate Evidence"}
            className="group flex flex-col items-center text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0B1F3B]"
          >
            <span className="inline-flex items-center justify-center transition-transform duration-200 group-hover:scale-[1.04] group-active:scale-[0.98] motion-reduce:transform-none">
              <ScanFolderIcon variant="police" className="h-52 w-52 sm:h-64 sm:w-64" />
            </span>

            <h2 className="mt-4 text-xl font-bold tracking-tight text-[#0B1F3B] sm:text-2xl">
              {isHi ? "साक्ष्य जांच" : "Investigate Evidence"}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "साक्ष्य फ़ाइलें देखने, चेतावनियों की पुष्टि या अस्वीकृति करने और ड्राफ़्ट रिपोर्ट निकालने के लिए साइन इन करें।"
                : "Sign in to review case files, confirm or reject findings, and export a draft report."}
            </p>
          </Link>
        </div>
      </div>
      </div>
      <HomeEnfSection />
      <HomeAboutSection />
    </div>
  );
}
