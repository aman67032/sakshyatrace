"use client";

import React, { useMemo, useRef, useState } from "react";
import { CheckCircle2, HelpCircle, Pause, Play, X } from "lucide-react";
import { Badge, Button, Count, Stage, Toast, Window, type Act } from "@/stageshow";

interface GuideState {
  selected: number;
  inspected: boolean;
  confirmed: boolean;
  reviewed: number;
}

const GUIDE_INIT: GuideState = {
  selected: 0,
  inspected: false,
  confirmed: false,
  reviewed: 0,
};

export function WorkbenchQuickGuide() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(false);

  const openModal = () => {
    setOpen(true);
    dialogRef.current?.showModal();
  };

  const closeModal = () => {
    setOpen(false);
    dialogRef.current?.close();
  };

  const script = useMemo(() => {
    if (!open || paused) return undefined;
    return async (a: Act<GuideState>) => {
      await a.wait(400);
      await a.click("g-row");
      await a.set({ selected: 1 });
      await a.wait(700);

      await a.move("g-proof", { duration: 600 });
      await a.set({ inspected: true });
      await a.wait(900);

      await a.click("g-confirm");
      await a.set({ confirmed: true, reviewed: 1 });
      await a.wait(1800);

      await a.snap(GUIDE_INIT);
    };
  }, [open, paused]);

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#bfcfde] bg-[#fffdf7] px-2.5 text-xs font-medium text-[#2c3e4e] hover:bg-[#eef3f7] hover:text-[#081825]"
        title="Open quick triage guide"
      >
        <HelpCircle className="h-3.5 w-3.5 text-[#2d120d]" />
        Guide
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="quick-guide-title"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
        className="dialog-material m-auto max-w-lg rounded-lg border border-[#bfcfde] bg-[#fffdf7] p-4 text-[#081825]"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="quick-guide-title" className="text-sm font-bold text-[#0b0b0b]">
              Quick triage guide
            </h2>
            <p className="mt-0.5 text-xs text-[#2c3e4e]">
              1. Pick a problem → 2. Check the proof → 3. Confirm or Reject
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="pressable inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#bfcfde] bg-[#eef3f7] px-2 py-1 text-xs font-semibold text-[#081825] hover:bg-[#fff8e6]"
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              {paused ? "Play" : "Pause"}
            </button>
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close guide"
              className="pressable inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md border border-[#bfcfde] bg-[#eef3f7] text-[#081825] hover:bg-[#fff8e6]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-[#bfcfde] bg-[#fff8e6]">
          {open && (
            <Stage<GuideState>
              key={paused ? "guide-paused" : "guide-auto"}
              width={440}
              height={250}
              initial={GUIDE_INIT}
              poster={{ selected: 1, inspected: true, confirmed: true, reviewed: 1 }}
              script={script}
              cursor={paused ? undefined : { at: "g-row", ripple: true }}
              accent="#2d120d"
              greys="warm"
              unframed
            >
              {(s) => (
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    padding: 14,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "#fff8e6",
                  }}
                >
                  <Window
                    title="Quick triage workflow"
                    style={{ width: 412, height: 220, position: "relative" }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "150px 1fr",
                        height: "100%",
                      }}
                    >
                      <div
                        style={{
                          padding: 10,
                          borderRight: "1px solid #bfcfde",
                          background: "#eef3f7",
                        }}
                      >
                        <div
                          data-target="g-row"
                          style={{
                            borderRadius: 6,
                            padding: 8,
                            background: "#fffdf7",
                            border: s.selected ? "1.5px solid #2d120d" : "1px solid #bfcfde",
                          }}
                        >
                          <Badge tone="danger">Step 1</Badge>
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 11,
                              fontWeight: 700,
                              color: "#0b0b0b",
                            }}
                          >
                            Select alert row
                          </div>
                        </div>
                        <div
                          style={{
                            marginTop: 8,
                            fontSize: 11,
                            color: "#536575",
                            fontFamily: "var(--ss-mono)",
                          }}
                        >
                          <Count value={s.reviewed} />/8 logged
                        </div>
                      </div>

                      <div
                        style={{
                          padding: 12,
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          background: "#fffdf7",
                        }}
                      >
                        <div
                          data-target="g-proof"
                          style={{
                            borderRadius: 6,
                            padding: 10,
                            border: s.inspected ? "1.5px solid #081825" : "1px solid #bfcfde",
                            background: s.inspected ? "#eef3f7" : "#fff8e6",
                          }}
                        >
                          <Badge tone={s.inspected ? "accent" : "neutral"}>Step 2</Badge>
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 11.5,
                              fontWeight: 700,
                              color: "#0b0b0b",
                            }}
                          >
                            Open Technical proof
                          </div>
                        </div>

                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                          <Button
                            data-target="g-confirm"
                            variant={s.confirmed ? "secondary" : "primary"}
                            size="medium"
                            icon={
                              s.confirmed ? <CheckCircle2 size={13} color="#081825" /> : undefined
                            }
                          >
                            {s.confirmed ? "Confirmed" : "Confirm issue"}
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        position: "absolute",
                        bottom: 10,
                        left: "50%",
                        transform: "translateX(-50%)",
                      }}
                    >
                      <Toast show={s.confirmed}>Added to audit report</Toast>
                    </div>
                  </Window>
                </div>
              )}
            </Stage>
          )}
        </div>
      </dialog>
    </>
  );
}
