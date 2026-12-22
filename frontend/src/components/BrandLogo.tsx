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
    tone === "light" ? "ring-1 ring-[#bfcfde]" : "ring-1 ring-[#081825]";

  return (
    <img
      src="/sakshyatrace-logo.jpg"
      alt="SakshyaTrace logo"
      className={`${className} shrink-0 rounded-full bg-[#081825] object-cover ${ringClass}`}
    />
  );
}
