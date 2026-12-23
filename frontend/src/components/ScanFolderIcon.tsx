"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";

interface ScanFolderIconProps {
  className?: string;
  variant?: "citizen" | "police";
}

const FOLDERS = {
  citizen: {
    src: "/citizen-folder.png",
    alt: "Open citizen evidence folder",
    hoverRotate: -2.2,
  },
  police: {
    src: "/police-folder.png",
    alt: "Expanding police investigation case folder",
    hoverRotate: 2.2,
  },
} as const;

/**
 * Clean, realistic evidence folder button driven by GSAP:
 * - No scanning lasers, brackets, ticks, or synthetic overlays
 * - Tactile desk-lift + subtle angle tilt + grounded shadow response on hover
 * - Honors prefers-reduced-motion
 */
export function ScanFolderIcon({
  className = "h-56 w-56",
  variant = "citizen",
}: ScanFolderIconProps) {
  const folder = FOLDERS[variant];
  const rootRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const img = imgRef.current;
    const shadow = shadowRef.current;
    if (!root || !img || !shadow) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      const onEnter = () => {
        gsap.to(img, {
          y: -10,
          scale: 1.04,
          rotation: folder.hoverRotate,
          duration: 0.32,
          ease: "power3.out",
          overwrite: "auto",
        });
        gsap.to(shadow, {
          scaleX: 0.9,
          opacity: 0.16,
          duration: 0.32,
          ease: "power3.out",
          overwrite: "auto",
        });
      };

      const onLeave = () => {
        gsap.to(img, {
          y: 0,
          scale: 1,
          rotation: 0,
          duration: 0.36,
          ease: "power3.out",
          overwrite: "auto",
        });
        gsap.to(shadow, {
          scaleX: 1,
          opacity: 0.24,
          duration: 0.36,
          ease: "power3.out",
          overwrite: "auto",
        });
      };

      const onDown = () => {
        gsap.to(img, {
          y: -4,
          scale: 0.985,
          duration: 0.12,
          ease: "power2.out",
          overwrite: "auto",
        });
      };

      const onUp = () => {
        gsap.to(img, {
          y: -10,
          scale: 1.04,
          duration: 0.18,
          ease: "power3.out",
          overwrite: "auto",
        });
      };

      root.addEventListener("pointerenter", onEnter);
      root.addEventListener("pointerleave", onLeave);
      root.addEventListener("pointerdown", onDown);
      root.addEventListener("pointerup", onUp);

      return () => {
        root.removeEventListener("pointerenter", onEnter);
        root.removeEventListener("pointerleave", onLeave);
        root.removeEventListener("pointerdown", onDown);
        root.removeEventListener("pointerup", onUp);
      };
    }, root);

    return () => {
      ctx.revert();
    };
  }, [folder.hoverRotate]);

  return (
    <div
      ref={rootRef}
      className={`relative flex items-center justify-center ${className}`}
    >
      {/* Grounded contact shadow */}
      <div
        ref={shadowRef}
        aria-hidden="true"
        className="pointer-events-none absolute right-[14%] bottom-[6%] left-[14%] h-4 rounded-full bg-[#081825] opacity-[0.24] blur-md"
      />
      <img
        ref={imgRef}
        src={folder.src}
        alt={folder.alt}
        draggable={false}
        className="relative z-10 h-full w-full select-none object-contain will-change-transform"
      />
    </div>
  );
}
