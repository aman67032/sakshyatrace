import React from "react";

interface BrandLogoProps {
  className?: string;
  tone?: "light" | "dark";
}

/**
 * SakshyaTrace brand emblem.
 */
export function BrandLogo({ className = "h-7 w-7", tone = "dark" }: BrandLogoProps) {
  const ringClass =
    tone === "light" ? "ring-1 ring-[#cbd5e1]" : "ring-1 ring-[#0f172a]";

  return (
    <img
      src="/sakshyatrace-logo.jpg"
      alt="SakshyaTrace logo"
      className={`${className} shrink-0 rounded-full bg-[#0f172a] object-cover ${ringClass}`}
    />
  );
}
