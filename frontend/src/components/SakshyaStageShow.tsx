"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  CheckCircle2,
  FileText,
  Lock,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import {
  Badge,
  Bar,
  Button,
  Chart,
  Check,
  Count,
  Meter,
  Stage,
  Toast,
  Window,
  type Act,
} from "@/stageshow";

type DemoTab = "FILES" | "ISSUES";
type DemoStep = 1 | 2 | 3 | 4;

interface DemoState {
  step: DemoStep;
  tab: DemoTab;
  vaultProgress: number;
  hashedCount: number;
  selectedIssue: "FORGERY" | "ENF";
  spliceFocused: boolean;
  reviewedCount: number;
  confirmed: boolean;
  toastText: string;
  showToast: boolean;
}

const STEP_LABELS: Array<{ id: DemoStep; short: string; caption: string }> = [
  { id: 1, short: "1. Hash vault", caption: "8 files SHA-256 hashed locally (offline)" },
  { id: 2, short: "2. Cross-check", caption: "Flags Rs 45,000 claim vs Rs 4,500 ledger + Canva PDF" },
  { id: 3, short: "3. 100 Hz ENF", caption: "Matches H1/003.wav (r = 0.9489) and spots 91.0 s splice (~3.8 min cap)" },
  { id: 4, short: "4. Sign off", caption: "Locks investigator decision into SHA-256 Sec. 63 chain" },
];

// Exact 100 Hz ENF-WHU snippet frequencies mapped onto chart points (49.98..50.09 Hz range scaled 10..95)
const ENF_PRE_SPLICE = [42, 46, 44, 49, 47, 51, 48, 45];
const ENF_FULL_TRACE = [42, 46, 44, 49, 47, 51, 48, 86, 82, 88, 84, 79];

function stateForBeat(step: DemoStep): DemoState {
  if (step === 1) {
    return {
      step: 1,
      tab: "FILES",
      vaultProgress: 1,
      hashedCount: 8,
      selectedIssue: "FORGERY",
      spliceFocused: false,
      reviewedCount: 0,
      confirmed: false,
      toastText: "Vaulted 8 files locally (SHA-256)",
      showToast: true,
    };
  }
  if (step === 2) {
    return {
      step: 2,
      tab: "ISSUES",
      vaultProgress: 1,
      hashedCount: 8,
      selectedIssue: "FORGERY",
      spliceFocused: false,
      reviewedCount: 0,
      confirmed: false,
      toastText: "",
      showToast: false,
    };
  }
  if (step === 3) {
    return {
      step: 3,
      tab: "ISSUES",
      vaultProgress: 1,
      hashedCount: 8,
      selectedIssue: "ENF",
      spliceFocused: true,
      reviewedCount: 0,
      confirmed: false,
      toastText: "",
      showToast: false,
    };
  }
  return {
    step: 4,
    tab: "ISSUES",
    vaultProgress: 1,
    hashedCount: 8,
    selectedIssue: "ENF",
    spliceFocused: true,
    reviewedCount: 1,
    confirmed: true,
    toastText: "Decision chained to SHA-256 BSA Sec. 63 audit log",
    showToast: true,
  };
}

const INITIAL_STATE: DemoState = {
  step: 1,
  tab: "FILES",
  vaultProgress: 0.18,
  hashedCount: 6,
  selectedIssue: "FORGERY",
  spliceFocused: false,
  reviewedCount: 0,
  confirmed: false,
  toastText: "",
  showToast: false,
};

export function SakshyaStageShow() {
  const [paused, setPaused] = useState(false);
  const [pinnedStep, setPinnedStep] = useState<DemoStep | null>(null);
  const [runKey, setRunKey] = useState(0);

  const poster = useMemo(
    () => stateForBeat(pinnedStep ?? 3),
    [pinnedStep]
  );

  const script = useMemo(() => {
    if (paused || pinnedStep !== null) return undefined;
    return async (a: Act<DemoState>) => {
      // Beat 1: Vault intake & hash lock
      await a.wait(450);
      await a.move("vault-drop");
      await a.set({
        vaultProgress: 1,
        hashedCount: 8,
        toastText: "8 artifacts hashed locally (SHA-256)",
        showToast: true,
      });
      await a.wait(1450);

      // Beat 2: Switch to Issues -> Inspect Rs 45k vs Rs 4.5k + Canva flag
      await a.set({ showToast: false });
      await a.click("tab-issues");
      await a.set({ step: 2, tab: "ISSUES", selectedIssue: "FORGERY" });
      await a.wait(2100);

      // Beat 3: Select 50 Hz ENF Audio Splice issue -> scrub to 91.0 s jump
      await a.click("issue-enf");
      await a.set({ step: 3, selectedIssue: "ENF" });
      await a.wait(500);
      await a.move("enf-chart", {
        duration: 950,
        path: (t, from, to) => ({
          x: from.x + (to.x - from.x) * t,
          y: from.y + Math.sin(t * Math.PI) * -14,
        }),
      });
      await a.set({ spliceFocused: true });
      await a.wait(1700);

      // Beat 4: Click Confirm issue -> roll counter 0 -> 1 & SHA-256 toast
      await a.click("confirm-btn");
      await a.set({
        step: 4,
        reviewedCount: 1,
        confirmed: true,
        toastText: "Saved to SHA-256 BSA Sec. 63 audit log",
        showToast: true,
      });
      await a.wait(2400);

      // Smooth reset at seam
      await a.snap(INITIAL_STATE);
    };
  }, [paused, pinnedStep]);

  const activeStepDisplay: DemoStep = pinnedStep ?? (paused ? 3 : 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-lg border border-[#bfcfde] bg-[#fff8e6]">
        <Stage<DemoState>
          key={`${runKey}-${paused ? "paused" : "auto"}-${pinnedStep ?? "loop"}`}
          width={860}
          height={450}
          compact={{ below: 640, width: 380, height: 420 }}
          initial={paused && pinnedStep ? stateForBeat(pinnedStep) : INITIAL_STATE}
          poster={poster}
          script={script}
          cursor={
            paused || pinnedStep !== null
              ? undefined
              : { at: "vault-drop", kind: "pointer", ripple: true }
          }
          accent="#2d120d"
          greys="warm"
          unframed
        >
          {(s, _rect, layout) => {
            const isCompact = layout === "compact";
            return (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  padding: isCompact ? 14 : 24,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  position: "relative",
                  background: "#fff8e6",
                }}
              >
                <Window
                  title="SakshyaTrace Workbench — CASE-SYN-001"
                  style={{
                    width: isCompact ? 352 : 804,
                    height: isCompact ? 386 : 398,
                    position: "relative",
                  }}
                >
                  {/* Simulated Workbench Top Header */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: isCompact ? "8px 12px" : "10px 18px",
                      borderBottom: "1px solid #bfcfde",
                      background: "#fffdf7",
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <span
                        data-target="tab-files"
                        style={{
                          padding: "4px 10px",
                          borderRadius: 6,
                          fontWeight: 600,
                          fontSize: 11,
                          background: s.tab === "FILES" ? "#2d120d" : "#eef3f7",
                          color: s.tab === "FILES" ? "#fff8e6" : "#081825",
                        }}
                      >
                        Files (<Count value={s.hashedCount} />)
                      </span>
                      <span
                        data-target="tab-issues"
                        style={{
                          padding: "4px 10px",
                          borderRadius: 6,
                          fontWeight: 600,
                          fontSize: 11,
                          background: s.tab === "ISSUES" ? "#2d120d" : "#eef3f7",
                          color: s.tab === "ISSUES" ? "#fff8e6" : "#081825",
                        }}
                      >
                        Issues (8)
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        style={{
                          fontFamily: "var(--ss-mono)",
                          fontSize: 11,
                          color: "#081825",
                          fontWeight: 600,
                        }}
                      >
                        <Count value={s.reviewedCount} />/8 verified
                      </span>
                      <Badge tone="neutral">Offline CPU</Badge>
                    </div>
                  </div>

                  {/* Body */}
                  {s.tab === "FILES" ? (
                    <div
                      style={{
                        padding: isCompact ? 12 : 18,
                        display: "grid",
                        gap: 12,
                        background: "#fffdf7",
                        height: "calc(100% - 44px)",
                      }}
                    >
                      <div
                        data-target="vault-drop"
                        style={{
                          border: "1.5px dashed #2d120d",
                          borderRadius: 8,
                          padding: isCompact ? 12 : 16,
                          background: "#eef3f7",
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: "#0b0b0b" }}>
                            Read-only SHA-256 Evidence Vault
                          </span>
                          <Badge tone="accent">~3.8 min audio cap</Badge>
                        </div>
                        <Meter value={s.vaultProgress} tone="accent" />
                        <div style={{ fontSize: 11, color: "#2c3e4e", fontFamily: "var(--ss-mono)" }}>
                          Originals isolated · CSV, CDR, TXT, PDF, JPG &amp; WAV hashed locally
                        </div>
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: isCompact ? "1fr" : "repeat(3, 1fr)",
                          gap: 10,
                        }}
                      >
                        {[
                          { name: "receipt_forged_45k.pdf", kind: "PDF metadata scan" },
                          { name: "real_whu_spliced_call.wav", kind: "100 Hz ENF trace" },
                          { name: "bank_statement.csv", kind: "UTC -> IST normalized" },
                        ].map((item) => (
                          <div
                            key={item.name}
                            style={{
                              border: "1px solid #bfcfde",
                              borderRadius: 6,
                              background: "#fffdf7",
                              padding: "10px 12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <Lock size={12} color="#081825" />
                              <span style={{ fontSize: 11, fontWeight: 700, color: "#0b0b0b" }}>
                                {item.name}
                              </span>
                            </div>
                            <span style={{ fontSize: 10.5, color: "#536575" }}>{item.kind}</span>
                            <Bar w={92} />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: isCompact ? "1fr" : "245px minmax(0, 1fr)",
                        height: "calc(100% - 44px)",
                      }}
                    >
                      {/* Issue List (hidden on compact to keep legibility on right pane) */}
                      {!isCompact && (
                        <div
                          style={{
                            borderRight: "1px solid #bfcfde",
                            padding: 12,
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                            background: "#eef3f7",
                          }}
                        >
                          <div
                            data-target="issue-forgery"
                            style={{
                              borderRadius: 6,
                              padding: 10,
                              border:
                                s.selectedIssue === "FORGERY"
                                  ? "1.5px solid #2d120d"
                                  : "1px solid #bfcfde",
                              background: "#fffdf7",
                            }}
                          >
                            <Badge tone="danger">High alert</Badge>
                            <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: "#0b0b0b" }}>
                              Rs 45,000 claim vs Rs 4,500 bank debit
                            </div>
                            <div style={{ marginTop: 2, fontSize: 10.5, color: "#536575" }}>
                              Canva PDF Editor 2.4 (+79.6h)
                            </div>
                          </div>

                          <div
                            data-target="issue-enf"
                            style={{
                              borderRadius: 6,
                              padding: 10,
                              border:
                                s.selectedIssue === "ENF"
                                  ? "1.5px solid #2d120d"
                                  : "1px solid #bfcfde",
                              background: "#fffdf7",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <Badge tone="danger">Audio splice</Badge>
                              <Check on={s.confirmed} />
                            </div>
                            <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: "#0b0b0b" }}>
                              50 Hz grid splice at 91.0 s
                            </div>
                            <div style={{ marginTop: 2, fontSize: 10.5, color: "#536575" }}>
                              real_whu_spliced_call.wav (100 Hz)
                            </div>
                          </div>

                          <div
                            style={{
                              borderRadius: 6,
                              padding: 10,
                              border: "1px solid #bfcfde",
                              background: "#fffdf7",
                              opacity: 0.8,
                            }}
                          >
                            <Badge tone="neutral">Control check</Badge>
                            <div style={{ marginTop: 6, fontSize: 11.5, fontWeight: 600, color: "#081825" }}>
                              H0/01.wav noisy audio (0 FP)
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Investigation Detail Pane */}
                      <div
                        style={{
                          padding: isCompact ? 12 : 16,
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          background: "#fffdf7",
                        }}
                      >
                        {s.selectedIssue === "FORGERY" ? (
                          <div style={{ display: "grid", gap: 10 }}>
                            <div style={{ fontSize: 14, fontWeight: 700, color: "#0b0b0b" }}>
                              Rs 45,000 WhatsApp claim vs Rs 4,500 bank debit
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                              <div
                                style={{
                                  border: "1px solid #940400",
                                  borderRadius: 6,
                                  padding: 10,
                                  background: "#f9e6e5",
                                }}
                              >
                                <div style={{ fontSize: 10.5, fontWeight: 600, color: "#940400" }}>
                                  Chat + PDF receipt
                                </div>
                                <div
                                  style={{
                                    marginTop: 4,
                                    fontFamily: "var(--ss-mono)",
                                    fontSize: 18,
                                    fontWeight: 800,
                                    color: "#0b0b0b",
                                  }}
                                >
                                  Rs 45,000
                                </div>
                              </div>
                              <div
                                style={{
                                  border: "1px solid #bfcfde",
                                  borderRadius: 6,
                                  padding: 10,
                                  background: "#eef3f7",
                                }}
                              >
                                <div style={{ fontSize: 10.5, fontWeight: 600, color: "#081825" }}>
                                  Official bank debit
                                </div>
                                <div
                                  style={{
                                    marginTop: 4,
                                    fontFamily: "var(--ss-mono)",
                                    fontSize: 18,
                                    fontWeight: 800,
                                    color: "#0b0b0b",
                                  }}
                                >
                                  Rs 4,500
                                </div>
                              </div>
                            </div>
                            <div
                              style={{
                                border: "1px solid #bfcfde",
                                borderRadius: 6,
                                padding: "8px 10px",
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                fontSize: 11,
                                color: "#2c3e4e",
                                background: "#fff8e6",
                              }}
                            >
                              <FileText size={14} color="#940400" />
                              <span>
                                UTR4288109921 · Edited in <b>Canva PDF Editor 2.4</b> (+79.6h)
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: "grid", gap: 10 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <AudioLines size={15} color="#081825" />
                                <span style={{ fontSize: 13.5, fontWeight: 700, color: "#0b0b0b" }}>
                                  ENF-WHU 100 Hz match &amp; splice jump
                                </span>
                              </div>
                              <Badge tone={s.spliceFocused ? "danger" : "accent"}>
                                {s.spliceFocused ? "Splice @ 91.0 s (0.0766 Hz)" : "r = 0.9489"}
                              </Badge>
                            </div>

                            <div
                              data-target="enf-chart"
                              style={{
                                border: "1px solid #bfcfde",
                                borderRadius: 6,
                                padding: 10,
                                background: "#fff8e6",
                              }}
                            >
                              <Chart
                                data={s.spliceFocused ? ENF_FULL_TRACE : ENF_PRE_SPLICE}
                                width={isCompact ? 304 : 492}
                                height={124}
                                area
                                dot
                              />
                              <div
                                style={{
                                  marginTop: 6,
                                  display: "flex",
                                  justifyContent: "space-between",
                                  fontFamily: "var(--ss-mono)",
                                  fontSize: 10.5,
                                  color: s.spliceFocused ? "#940400" : "#536575",
                                  fontWeight: s.spliceFocused ? 700 : 500,
                                }}
                              >
                                <span>003.wav vs 003_ref.wav · 0.0 s lag error</span>
                                <span>{s.spliceFocused ? "Cut @ 91.0 s" : "Aligned to grid"}</span>
                              </div>
                            </div>
                          </div>
                        )}

                        <div
                          style={{
                            marginTop: 10,
                            paddingTop: 10,
                            borderTop: "1px solid #bfcfde",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <span style={{ fontSize: 11, color: "#536575" }}>
                            Reviewer: <b style={{ fontFamily: "var(--ss-mono)", color: "#081825" }}>IO_ANALYST_01</b>
                          </span>
                          <Button
                            data-target="confirm-btn"
                            variant={s.confirmed ? "secondary" : "primary"}
                            size="medium"
                            icon={s.confirmed ? <CheckCircle2 size={13} color="#081825" /> : undefined}
                          >
                            {s.confirmed ? "Confirmed" : "Confirm issue"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* StageShow Toast inside product window */}
                  <div
                    style={{
                      position: "absolute",
                      bottom: 14,
                      left: "50%",
                      transform: "translateX(-50%)",
                      zIndex: 20,
                    }}
                  >
                    <Toast show={s.showToast}>{s.toastText}</Toast>
                  </div>
                </Window>
              </div>
            );
          }}
        </Stage>
      </div>

      {/* Interactive Beat Controls & Caption */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#bfcfde] bg-[#fffdf7] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Walkthrough steps">
          {STEP_LABELS.map((item) => {
            const active = pinnedStep === item.id || (!pinnedStep && activeStepDisplay === item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={pinnedStep === item.id}
                onClick={() => {
                  setPinnedStep(item.id);
                  setPaused(true);
                }}
                className={`pressable min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold ${
                  active
                    ? "bg-[#2d120d] text-[#fff8e6]"
                    : "bg-[#eef3f7] text-[#081825] hover:bg-[#bfcfde]/60"
                }`}
              >
                {item.short}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (paused || pinnedStep !== null) {
                setPinnedStep(null);
                setPaused(false);
                setRunKey((k) => k + 1);
              } else {
                setPaused(true);
              }
            }}
            className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#bfcfde] bg-[#fffdf7] px-2.5 py-1 text-xs font-semibold text-[#081825] hover:bg-[#eef3f7]"
          >
            {paused || pinnedStep !== null ? (
              <>
                <Play className="h-3.5 w-3.5 text-[#2d120d]" />
                Auto-play loop
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setPinnedStep(null);
              setPaused(false);
              setRunKey((k) => k + 1);
            }}
            className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#bfcfde] bg-[#eef3f7] px-2.5 py-1 text-xs font-semibold text-[#081825] hover:bg-[#bfcfde]/60"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Replay
          </button>

          <Link
            href="/workbench"
            className="pressable inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[#bfcfde] bg-[#f2e8e5] px-3 py-1 text-xs font-semibold text-[#2d120d] hover:bg-[#e5d5d0]"
          >
            Try live
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {pinnedStep !== null && (
        <p className="px-1 text-xs text-[#536575]">
          <span className="font-semibold text-[#0b0b0b]">
            Step {pinnedStep}:
          </span>{" "}
          {STEP_LABELS.find((b) => b.id === pinnedStep)?.caption}
        </p>
      )}
    </div>
  );
}
