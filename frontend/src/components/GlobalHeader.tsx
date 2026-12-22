"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useLanguage } from "@/lib/i18n";

export function GlobalHeader() {
  const pathname = usePathname();
  const { locale, setLocale } = useLanguage();

  return (
    <header className="sticky top-0 z-40 border-b border-[#cbd5e1] bg-[#ffffff]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 text-[#0f172a] transition-colors hover:text-[#1a3e6f]"
          >
            <BrandLogo className="h-7 w-7" tone="dark" />
            <span className="text-base font-bold tracking-tight">SakshyaTrace</span>
          </Link>

          <span className="inline-flex items-center gap-1.5 border-l border-[#cbd5e1] pl-3 text-xs font-medium text-[#475569]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#1a3e6f]" aria-hidden="true" />
            <span>{locale === "hi" ? "ऑन-डिवाइस" : "Local only"}</span>
          </span>
        </div>

        <nav aria-label="Primary" className="flex flex-wrap items-center gap-3 sm:gap-5">
          <Link
            href="/"
            className={`text-sm transition-colors ${
              pathname === "/"
                ? "font-semibold text-[#1a3e6f] underline decoration-[#1a3e6f] underline-offset-4"
                : "font-medium text-[#334155] hover:text-[#0f172a]"
            }`}
          >
            {locale === "hi" ? "होम" : "Home"}
          </Link>

          <Link
            href="/story"
            className={`text-sm transition-colors ${
              pathname === "/story"
                ? "font-semibold text-[#1a3e6f] underline decoration-[#1a3e6f] underline-offset-4"
                : "font-medium text-[#334155] hover:text-[#0f172a]"
            }`}
          >
            {locale === "hi" ? "परिचय" : "About"}
          </Link>

          <a
            href="tel:1930"
            className="text-sm font-medium text-[#334155] transition-colors hover:text-[#991b1b]"
          >
            {locale === "hi" ? "संपर्क" : "Contact"}
          </a>

          <div
            role="group"
            aria-label="Language toggle"
            className="inline-flex overflow-hidden rounded-md border border-[#cbd5e1] bg-[#ffffff] text-xs font-semibold"
          >
            <button
              type="button"
              onClick={() => setLocale("en")}
              aria-pressed={locale === "en"}
              className={`px-2 py-1 transition-colors ${
                locale === "en"
                  ? "bg-[#1a3e6f] text-[#ffffff]"
                  : "text-[#334155] hover:bg-[#f1f5f9]"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLocale("hi")}
              aria-pressed={locale === "hi"}
              className={`border-l border-[#cbd5e1] px-2 py-1 transition-colors ${
                locale === "hi"
                  ? "bg-[#1a3e6f] text-[#ffffff]"
                  : "text-[#334155] hover:bg-[#f1f5f9]"
              }`}
            >
              HI
            </button>
          </div>

          <Link
            href="/workbench"
            className="rounded-md border border-[#0f172a] bg-[#ffffff] px-3 py-1.5 text-sm font-semibold text-[#0f172a] transition-colors hover:bg-[#0f172a] hover:text-[#ffffff]"
          >
            {locale === "hi" ? "पुलिस लॉगिन" : "Police Login"}
          </Link>
        </nav>
      </div>
    </header>
  );
}
