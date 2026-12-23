"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useLanguage } from "@/lib/i18n";

export function GlobalHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, setLocale } = useLanguage();

  const isHome = pathname === "/";

  return (
    <header
      className={`z-40 border-b border-[#BFD3E6]/70 bg-[#F4F1EA]/92 backdrop-blur-md ${
        isHome ? "fixed top-0 right-0 left-0" : "sticky top-0"
      }`}
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          {!isHome && (
            <button
              type="button"
              onClick={() => {
                const evt = new CustomEvent("sakshya:back", { cancelable: true });
                const notHandled = window.dispatchEvent(evt);
                if (notHandled) router.back();
              }}
              aria-label={locale === "hi" ? "वापस जाएं" : "Go back"}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-md px-2 text-sm font-medium text-[#0B1F3B] transition-colors hover:bg-[#BFD3E6]/70 hover:text-[#0B1F3B]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locale === "hi" ? "वापस" : "Back"}</span>
            </button>
          )}
          <Link
            href="/"
            className="flex items-center gap-2 text-[#0B1F3B] transition-colors hover:text-[#0B1F3B]"
          >
            <BrandLogo className="h-7 w-7" tone="dark" />
            <span className="text-base font-bold tracking-tight">SakshyaTrace</span>
          </Link>
        </div>

        <nav aria-label="Primary" className="flex flex-wrap items-center gap-3 sm:gap-5">
          <Link
            href="/"
            className={`text-sm transition-colors ${
              pathname === "/"
                ? "font-semibold text-[#0B1F3B] underline decoration-[#0B1F3B] underline-offset-4"
                : "font-medium text-[#223854] hover:text-[#0B1F3B]"
            }`}
          >
            {locale === "hi" ? "होम" : "Home"}
          </Link>

          <Link
            href="/enf-lab"
            className={`text-sm transition-colors ${
              pathname === "/enf-lab"
                ? "font-semibold text-[#0B1F3B] underline decoration-[#0B1F3B] underline-offset-4"
                : "font-medium text-[#223854] hover:text-[#0B1F3B]"
            }`}
          >
            {locale === "hi" ? "50 Hz ENF लैब" : "50 Hz ENF Lab"}
          </Link>

          <Link
            href="/#about"
            onClick={(e) => {
              if (pathname === "/") {
                e.preventDefault();
                document.getElementById("about")?.scrollIntoView({ behavior: "smooth" });
              }
            }}
            className="text-sm font-medium text-[#223854] transition-colors hover:text-[#0B1F3B]"
          >
            {locale === "hi" ? "परिचय" : "About"}
          </Link>

          <a
            href="tel:1930"
            className="text-sm font-medium text-[#223854] transition-colors hover:text-[#991b1b]"
          >
            {locale === "hi" ? "संपर्क" : "Contact"}
          </a>

          <div
            role="group"
            aria-label="Language toggle"
            className="inline-flex overflow-hidden rounded-md border border-[#BFD3E6] bg-[#F4F1EA] text-xs font-semibold"
          >
            <button
              type="button"
              onClick={() => setLocale("en")}
              aria-pressed={locale === "en"}
              className={`px-2 py-1 transition-colors ${
                locale === "en"
                  ? "bg-[#0B1F3B] text-[#F4F1EA]"
                  : "text-[#223854] hover:bg-[#E5EEF6]"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLocale("hi")}
              aria-pressed={locale === "hi"}
              className={`border-l border-[#BFD3E6] px-2 py-1 transition-colors ${
                locale === "hi"
                  ? "bg-[#0B1F3B] text-[#F4F1EA]"
                  : "text-[#223854] hover:bg-[#E5EEF6]"
              }`}
            >
              HI
            </button>
          </div>
        </nav>
      </div>
    </header>
  );
}
