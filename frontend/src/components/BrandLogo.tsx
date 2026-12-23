import React from "react";

interface BrandLogoProps {
  className?: string;
  tone?: "light" | "dark";
}

/**
 * SakshyaTrace brand emblem (transparent geometric wireframe sphere).
 */
export function BrandLogo({ className = "h-7 w-7", tone = "dark" }: BrandLogoProps) {
  return (
    <img
      src="/sakshyatrace-logo.png"
      alt="SakshyaTrace logo"
      className={`${className} shrink-0 object-contain ${
        tone === "light" ? "brightness-0 invert" : ""
      }`}
    />
  );
}
