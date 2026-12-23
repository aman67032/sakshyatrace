"use client";

import React from "react";
import { useLanguage } from "@/lib/i18n";

export function GlobalFooter() {
  const { locale } = useLanguage();

  return (
    <footer className="mt-auto border-t border-[#BFD3E6] bg-[#F4F1EA]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-3 text-center text-xs text-[#223854] sm:px-6">
        <span>
          {locale === "hi" ? "हेल्पलाइन: " : "Helpline "}
          <a
            href="tel:1930"
            className="font-semibold text-[#991b1b] hover:text-[#7f1d1d] hover:underline"
          >
            1930
          </a>
        </span>
        <span className="text-[#BFD3E6]" aria-hidden="true">
          ·
        </span>
        <a
          href="https://cybercrime.gov.in"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[#0B1F3B] underline decoration-[#BFD3E6] underline-offset-2 hover:text-[#0B1F3B]"
        >
          cybercrime.gov.in
        </a>
        <span className="text-[#BFD3E6]" aria-hidden="true">
          ·
        </span>
        <span className="text-[#455972]">
          {locale === "hi"
            ? "ऑडियो सीमा ~3.8 मि. · Target design नियोजित सुविधाएं दर्शाता है"
            : "Audio cap ~3.8 min · Target design marks planned features"}
        </span>
      </div>
    </footer>
  );
}
