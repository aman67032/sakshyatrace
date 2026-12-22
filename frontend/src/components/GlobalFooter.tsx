"use client";

import React from "react";
import { useLanguage } from "@/lib/i18n";

export function GlobalFooter() {
  const { locale } = useLanguage();

  return (
    <footer className="mt-auto border-t border-[#cbd5e1] bg-[#ffffff]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-3 text-center text-xs text-[#334155] sm:px-6">
        <span>
          {locale === "hi" ? "हेल्पलाइन: " : "Helpline "}
          <a
            href="tel:1930"
            className="font-semibold text-[#991b1b] hover:text-[#7f1d1d] hover:underline"
          >
            1930
          </a>
        </span>
        <span className="text-[#cbd5e1]" aria-hidden="true">
          ·
        </span>
        <a
          href="https://cybercrime.gov.in"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[#0f172a] underline decoration-[#cbd5e1] underline-offset-2 hover:text-[#1a3e6f]"
        >
          cybercrime.gov.in
        </a>
        <span className="text-[#cbd5e1]" aria-hidden="true">
          ·
        </span>
        <span className="text-[#475569]">
          {locale === "hi"
            ? "ऑडियो सीमा ~3.8 मि. · Target design नियोजित सुविधाएं दर्शाता है"
            : "Audio cap ~3.8 min · Target design marks planned features"}
        </span>
      </div>
    </footer>
  );
}
