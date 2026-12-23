"use client";

import React, { useState } from "react";
import {
  AudioLines,
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  MessageSquareText,
  Radio,
  Video,
} from "lucide-react";
import type { CaseMetrics, EnfPlotData, EvidenceFile } from "@/lib/types";

interface EvidenceVaultProps {
  files: EvidenceFile[];
  metrics: CaseMetrics;
  enfPlot: EnfPlotData | null;
  selectedFileId: string | null;
  onSelectFile: (fileId: string | null) => void;
}

const SOURCE_ICON: Record<EvidenceFile["source_type"], React.ReactNode> = {
  BANK_CSV: <FileSpreadsheet className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  CDR_CSV: <Radio className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  WHATSAPP_TXT: <MessageSquareText className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  PDF_DOC: <FileText className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  IMAGE: <ImageIcon className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  AUDIO_WAV: <AudioLines className="h-4 w-4 text-[#0B1F3B]" strokeWidth={1.75} />,
  VIDEO_MP4: <Video className="h-4 w-4 text-[#0B1F3B]" strokeWidth={1.75} />,
  GRID_LOG: <Radio className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  IPDR_CSV: <Radio className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  SDR_CSV: <FileSpreadsheet className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  TOWER_DUMP_CSV: <Radio className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  NCRP_CSV: <FileSpreadsheet className="h-4 w-4 text-[#991b1b]" strokeWidth={1.75} />,
  EMAIL_EML: <MessageSquareText className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  STRUCTURED_LOG: <FileText className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  DOCX_DOC: <FileText className="h-4 w-4 text-[#223854]" strokeWidth={1.75} />,
  ARCHIVE_ZIP: <FileSpreadsheet className="h-4 w-4 text-[#0B1F3B]" strokeWidth={1.75} />,
};

export function EvidenceVault({
  files,
  metrics,
  enfPlot,
  selectedFileId,
  onSelectFile,
}: EvidenceVaultProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (e: React.MouseEvent, ef: EvidenceFile) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(ef.sha256_hash);
      setCopiedId(ef.file_id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard unavailability in headless environments
    }
  };

  return (
    <aside
      aria-label="Evidence vault"
      className="flex flex-col gap-4 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-3.5"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#0B1F3B]" strokeWidth={1.75} />
          <h2 className="text-sm font-semibold text-[#0B1F3B]">Evidence vault</h2>
        </div>
        {selectedFileId && (
          <button
            type="button"
            onClick={() => onSelectFile(null)}
            className="min-h-[32px] rounded-md px-2 py-1 text-xs font-medium text-[#0B1F3B] hover:bg-[#BFD3E6]"
          >
            Show all
          </button>
        )}
      </div>

      {/* Unified quiet summary block */}
      <div className="rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#223854]">Source-linked</span>
          <span className="font-mono font-semibold text-[#0B1F3B] tabular-nums">
            {metrics.source_linkage_pct.toFixed(0)}%
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[#223854]">Reviewed leads</span>
          <span className="font-mono font-semibold text-[#0B1F3B] tabular-nums">
            {metrics.reviewed_count} / {metrics.findings_count}
          </span>
        </div>
        {enfPlot?.correlation_r !== null && enfPlot?.correlation_r !== undefined && (
          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[#BFD3E6] pt-1.5">
            <span className="text-[#223854]">ENF-WHU match</span>
            <span className="font-mono font-semibold text-[#0B1F3B] tabular-nums">
              r = {enfPlot.correlation_r.toFixed(4)} ({enfPlot.harmonic_used_hz} Hz)
            </span>
          </div>
        )}
      </div>

      {/* Vault File List */}
      <div className="flex flex-col gap-2">
        {files.map((ef) => {
          const isSelected = selectedFileId === ef.file_id;
          return (
            <div
              key={ef.file_id}
              onClick={() => onSelectFile(isSelected ? null : ef.file_id)}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectFile(isSelected ? null : ef.file_id);
                }
              }}
              className={`rounded-md border p-2.5 text-left transition-colors ${
                isSelected
                  ? "border-[#1a3e6f] bg-[#BFD3E6]"
                  : "border-[#BFD3E6] bg-[#F4F1EA] hover:bg-[#E5EEF6]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {SOURCE_ICON[ef.source_type]}
                  <span
                    className="truncate text-xs font-semibold text-[#0B1F3B]"
                    title={ef.original_name}
                  >
                    {ef.original_name}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10.5px] text-[#455972]">
                  {ef.file_id}
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[10.5px] text-[#223854] tabular-nums">
                  {ef.sha256_hash.slice(0, 14)}…
                </span>
                <button
                  type="button"
                  onClick={(e) => handleCopy(e, ef)}
                  aria-label={`Copy SHA-256 hash for ${ef.original_name}`}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 text-[11px] font-medium text-[#0B1F3B] hover:bg-[#cbd5e1]/40 sm:min-h-[24px]"
                >
                  {copiedId === ef.file_id ? (
                    <>
                      <Check className="h-3 w-3 text-[#0B1F3B]" strokeWidth={2} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" strokeWidth={1.75} />
                      Copy hash
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
