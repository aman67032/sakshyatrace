"use client";

import React from "react";
import Link from "next/link";
import { ShieldCheck, FolderSearch, ArrowRight, Info } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

export function TwoDoorHome() {
  const { locale } = useLanguage();
  const isHi = locale === "hi";

  return (
    <div className="relative flex w-full flex-1 flex-col justify-center overflow-hidden">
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
        className="pointer-events-none absolute inset-0 bg-[#e9edf2]/55"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-8 text-center sm:mb-10">
        <h1 className="text-3xl font-bold tracking-tight text-[#0b0b0b] sm:text-4xl">
          {isHi
            ? "चुनें कि आप फ़ाइल की जांच कैसे करना चाहते हैं"
            : "Choose how you want to check a file"}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm text-[#334155] sm:text-base">
          {isHi
            ? "ब्राउज़र में फ़ाइल जांचें, या आधिकारिक केस की समीक्षा के लिए साइन इन करें।"
            : "Inspect a file in your browser, or sign in to review an official investigation case."}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
        {/* Door 1: Scan & Verify */}
        <Link
          href="/verify"
          className="group flex flex-col rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-6 transition-colors hover:border-[#1a3e6f] sm:p-8"
        >
          <div className="mb-5 flex items-center justify-between gap-2">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <span className="inline-flex items-center rounded-md border border-[#cbd5e1] bg-[#f1f5f9] px-2.5 py-1 text-[11px] font-medium text-[#0f172a]">
              {isHi ? "सभी के लिए खुला · ब्राउज़र में" : "Open to all · Runs in browser"}
            </span>
          </div>

          <h2 className="text-lg font-bold tracking-tight text-[#0b0b0b] sm:text-xl">
            {isHi ? "स्कैन और सत्यापन" : "Scan & Verify"}
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-[#334155]">
            {isHi
              ? "फ़ोटो, PDF, चैट, ऑडियो क्लिप या वीडियो में छेड़छाड़ के संकेत जांचें। फ़ाइलें इसी डिवाइस पर रहती हैं।"
              : "Check a photo, PDF, chat export, audio clip, or video for signs of editing. Files stay on this device."}
          </p>

          <div className="mt-5 inline-flex items-center gap-1.5 text-xs text-[#475569]">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>{isHi ? "~3.8 मिनट ब्राउज़र ऑडियो सीमा" : "~3.8 min browser audio cap"}</span>
          </div>

          <div className="mt-5 flex min-h-[44px] items-center justify-between border-t border-[#cbd5e1] pt-3 text-sm font-semibold text-[#1a3e6f]">
            <span>{isHi ? "स्कैन और सत्यापन खोलें" : "Open quick scan"}</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>

        {/* Door 2: Investigate Evidence */}
        <Link
          href="/workbench"
          className="group flex flex-col rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-6 transition-colors hover:border-[#1a3e6f] sm:p-8"
        >
          <div className="mb-5 flex items-center justify-between gap-2">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-[#cbd5e1] bg-[#e8eff7] text-[#1a3e6f]">
              <FolderSearch className="h-5 w-5" />
            </span>
            <span className="inline-flex items-center rounded-md border border-[#cbd5e1] bg-[#e8eff7] px-2.5 py-1 text-[11px] font-medium text-[#1a3e6f]">
              {isHi ? "अधिकृत अधिकारी · साइन इन" : "Authorized officers · Sign in"}
            </span>
          </div>

          <h2 className="text-lg font-bold tracking-tight text-[#0b0b0b] sm:text-xl">
            {isHi ? "साक्ष्य जांच" : "Investigate Evidence"}
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-[#334155]">
            {isHi
              ? "साक्ष्य फ़ाइलें देखने, चेतावनियों की पुष्टि या अस्वीकृति करने और ड्राफ़्ट रिपोर्ट निकालने के लिए साइन इन करें।"
              : "Sign in to review case files, confirm or reject findings, and export a draft report."}
          </p>

          <div className="mt-5 inline-flex items-center gap-2 text-xs text-[#475569]">
            <span className="rounded-md border border-[#cbd5e1] bg-[#e8eff7] px-1.5 py-0.5 font-medium text-[#1a3e6f]">
              {isHi ? "लक्षित डिज़ाइन" : "Target design"}
            </span>
            <span>{isHi ? "अधिकारी RBAC नियोजित" : "Planned officer RBAC"}</span>
          </div>

          <div className="mt-5 flex min-h-[44px] items-center justify-between border-t border-[#cbd5e1] pt-3 text-sm font-semibold text-[#1a3e6f]">
            <span>{isHi ? "वर्कबेंच खोलें" : "Open workbench"}</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>
      </div>
      </div>
    </div>
  );
}
