import React from "react";

interface BrandLogoProps {
  className?: string;
  tone?: "light" | "dark";
}

/**
 * Custom geometric SakshyaTrace brand emblem:
 * Forensic octagonal seal + calibrated 50 Hz verification trace.
 * Replaces generic icon-library logos across all surfaces.
 */
export function BrandLogo({ className = "h-6 w-6", tone = "dark" }: BrandLogoProps) {
  const frameStroke = tone === "light" ? "#93C5FD" : "#1A3E6F";
  const waveStroke = tone === "light" ? "#5EEAD4" : "#0E6B7E";
  const fillBg = tone === "light" ? "#0F1D33" : "#EEF3F9";

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.5L27 7.2V16.2C27 22.8 22.3 27.6 16 29.5C9.7 27.6 5 22.8 5 16.2V7.2L16 2.5Z"
        fill={fillBg}
        stroke={frameStroke}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 16.2H11.5L13.6 11.4L16.4 20.8L18.8 14.2L20.5 16.2H23.5"
        stroke={waveStroke}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
