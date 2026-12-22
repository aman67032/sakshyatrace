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
    <header className="sticky top-0 z-40 border-b border-[#bfcfde] bg-[#fffdf7]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 text-[#081825] transition-colors hover:text-[#2d120d]"
          >
            <BrandLogo className="h-7 w-7" tone="dark" />
            <span className="text-base font-bold tracking-tight">SakshyaTrace</span>
          </Link>

          <span className="inline-flex items-center gap-1.5 border-l border-[#bfcfde] pl-3 text-xs font-medium text-[#536575]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#2d120d]" aria-hidden="true" />
            <span>{locale === "hi" ? "ऑन-डिवाइस" : "Local only"}</span>
          </span>
        </div>

        <nav aria-label="Primary" className="flex flex-wrap items-center gap-3 sm:gap-5">
          <Link
            href="/"
            className={`text-sm transition-colors ${
              pathname === "/"
                ? "font-semibold text-[#2d120d] underline decoration-[#2d120d] underline-offset-4"
                : "font-medium text-[#2c3e4e] hover:text-[#081825]"
            }`}
          >
            {locale === "hi" ? "होम" : "Home"}
          </Link>

          <Link
            href="/story"
            className={`text-sm transition-colors ${
              pathname === "/story"
                ? "font-semibold text-[#2d120d] underline decoration-[#2d120d] underline-offset-4"
                : "font-medium text-[#2c3e4e] hover:text-[#081825]"
            }`}
          >
            {locale === "hi" ? "परिचय" : "About"}
          </Link>

          <a
            href="tel:1930"
            className="text-sm font-medium text-[#2c3e4e] transition-colors hover:text-[#940400]"
          >
            {locale === "hi" ? "संपर्क" : "Contact"}
          </a>

          <div
            role="group"
            aria-label="Language toggle"
            className="inline-flex overflow-hidden rounded-md border border-[#bfcfde] bg-[#fffdf7] text-xs font-semibold"
          >
            <button
              type="button"
              onClick={() => setLocale("en")}
              aria-pressed={locale === "en"}
              className={`px-2 py-1 transition-colors ${
                locale === "en"
                  ? "bg-[#2d120d] text-[#fffdf7]"
                  : "text-[#2c3e4e] hover:bg-[#eef3f7]"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLocale("hi")}
              aria-pressed={locale === "hi"}
              className={`border-l border-[#bfcfde] px-2 py-1 transition-colors ${
                locale === "hi"
                  ? "bg-[#2d120d] text-[#fffdf7]"
                  : "text-[#2c3e4e] hover:bg-[#eef3f7]"
              }`}
            >
              HI
            </button>
          </div>

          <Link
            href="/workbench"
            className="rounded-md border border-[#081825] bg-[#fffdf7] px-3 py-1.5 text-sm font-semibold text-[#081825] transition-colors hover:bg-[#081825] hover:text-[#fffdf7]"
          >
            {locale === "hi" ? "पुलिस लॉगिन" : "Police Login"}
          </Link>
        </nav>
      </div>
    </header>
  );
}
