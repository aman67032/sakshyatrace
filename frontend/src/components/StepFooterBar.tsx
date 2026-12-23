"use client";

import React from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

interface StepFooterBarProps {
  prevLabel?: string;
  onPrev?: () => void;
  nextLabel?: string;
  onNext?: () => void;
  statusNote?: string;
}

export function StepFooterBar({
  prevLabel,
  onPrev,
  nextLabel,
  onNext,
  statusNote,
}: StepFooterBarProps) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-4 py-3 sm:px-5">
      <div>
        {prevLabel && onPrev ? (
          <button
            type="button"
            onClick={onPrev}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-3.5 text-xs font-semibold text-[#0B1F3B] transition-colors hover:bg-[#BFD3E6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{prevLabel}</span>
          </button>
        ) : null}
      </div>

      {statusNote && (
        <span className="hidden font-mono text-[11px] text-[#455972] md:inline">
          {statusNote}
        </span>
      )}

      <div>
        {nextLabel && onNext ? (
          <button
            type="button"
            onClick={onNext}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-md bg-[#0B1F3B] px-4 text-xs font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B]"
          >
            <span>{nextLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
