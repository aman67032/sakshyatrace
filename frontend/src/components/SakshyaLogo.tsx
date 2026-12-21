import React from "react";

interface SakshyaLogoProps {
  className?: string;
}

/**
 * Custom SakshyaTrace emblem: octagonal evidentiary seal with a calibrated 50 Hz trace.
 */
export function SakshyaLogo({ className = "h-5 w-5" }: SakshyaLogoProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 2.25L19.5 5.6V11.8C19.5 16.45 16.3 20.55 12 21.75C7.7 20.55 4.5 16.45 4.5 11.8V5.6L12 2.25Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M7 12.2H9.3L10.75 8.5L13.25 15.5L14.7 12.2H17"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
