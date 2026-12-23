"use client";

import React, { useEffect, useRef } from "react";
import { animate, createScope } from "animejs";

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
 * Clean, realistic evidence folder button driven by Anime.js:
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

    const scope = createScope({ root }).add(() => {
      const onEnter = () => {
        animate(img, {
          translateY: -10,
          scale: 1.04,
          rotate: folder.hoverRotate,
          duration: 320,
          ease: "out(3)",
        });
        animate(shadow, {
          scaleX: 0.9,
          opacity: 0.16,
          duration: 320,
          ease: "out(3)",
        });
      };

      const onLeave = () => {
        animate(img, {
          translateY: 0,
          scale: 1,
          rotate: 0,
          duration: 360,
          ease: "out(3)",
        });
        animate(shadow, {
          scaleX: 1,
          opacity: 0.24,
          duration: 360,
          ease: "out(3)",
        });
      };

      const onDown = () => {
        animate(img, {
          translateY: -4,
          scale: 0.985,
          duration: 120,
          ease: "out(2)",
        });
      };

      const onUp = () => {
        animate(img, {
          translateY: -10,
          scale: 1.04,
          duration: 180,
          ease: "out(3)",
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
    });

    return () => {
      scope.revert();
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
