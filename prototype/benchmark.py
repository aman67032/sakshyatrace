"""Run end-to-end SakshyaTrace benchmark on real ENF-WHU-Dataset audio + zero-PII Case-SYN-001."""

from __future__ import annotations

import csv
import json
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from engine import record_review_decision, run_case_analysis, verify_audit_chain
from generate_synthetic_case import generate_case


def run_benchmark() -> dict:
    data_dir = ROOT / "data" / "case_syn_001"
    vault_dir = ROOT / "vault"
    results_dir = ROOT / "results"
    results_dir.mkdir(parents=True, exist_ok=True)
    db_path = results_dir / "sakshyatrace.db"

    generate_case(data_dir)

    t0 = time.perf_counter()
    output = run_case_analysis("CASE-SYN-001", data_dir, vault_dir, db_path)
    runtime_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    gt = json.loads((data_dir / "ground_truth.json").read_text(encoding="utf-8"))
    findings = output["findings"]

    for fnd in findings:
        cat = fnd["category"]
        if cat == "BENIGN_REENCODE_WARNING":
            action, note = "DISMISSED_BENIGN", "Verified legitimate UTR4288109988 in Bank CSV."
        elif cat == "ENF_LOW_SNR_INCONCLUSIVE":
            action, note = "MARKED_INCONCLUSIVE", "Real H0 clip lacks reliable ENF; excluded from timeline."
        else:
            action, note = "CONFIRMED", "Verified raw source excerpt and provenance hash."
        record_review_decision(db_path, fnd["finding_id"], "IO_TRAINEE_01", action, note)

    audit_ok = verify_audit_chain(db_path)

    detected_alerts = {f["category"] for f in findings if f["is_alert"]}
    detected_all = {f["category"] for f in findings}
    expected_positives = set(gt["expected_positive_findings"])

    tp_positives = sorted(detected_alerts & expected_positives)
    fn_limitations = len(gt["documented_limitations"])
    missed_positives = sorted(expected_positives - detected_alerts)
    fp_alerts = sorted(detected_alerts - expected_positives)

    benign_wa_ok = "BENIGN_REENCODE_WARNING" in detected_all and not any(
        f["category"] == "METADATA_TAMPER" and "IMG-20261014-WA0004" in str(f["evidence_pointers"])
        for f in findings
    )
    h0_ok = "ENF_LOW_SNR_INCONCLUSIVE" in detected_all and not any(
        f["category"] == "ENF_TIMESTAMP_RECOVERED" and "real_whu_h0_no_enf" in str(f["evidence_pointers"])
        for f in findings
    )

    tp = len(tp_positives)
    fp = len(fp_alerts)
    fn = len(missed_positives) + fn_limitations
    precision = round(tp / (tp + fp), 4) if (tp + fp) else 0.0
    recall = round(tp / (tp + fn), 4) if (tp + fn) else 0.0
    false_alarm_rate_pct = round((fp / max(1, len(gt["benign_controls"]) + fp)) * 100.0, 2)

    linked_count = sum(
        1
        for f in findings
        if f["evidence_pointers"]
        and all(p.get("sha256") and p.get("locator") and p.get("raw_excerpt") for p in f["evidence_pointers"])
    )
    linkage_pct = round(100.0 * linked_count / max(1, len(findings)), 2)

    enf_call = output["enf_details"].get("real_whu_spliced_call.wav", {})
    enf_h0 = output["enf_details"].get("real_whu_h0_no_enf.wav", {})
    matched_iso = enf_call.get("match", {}).get("matched_start_iso")
    true_dt = datetime.fromisoformat(gt["expected_enf_true_start_iso"])
    ts_error_sec = (
        round(abs((datetime.fromisoformat(matched_iso) - true_dt).total_seconds()), 2)
        if matched_iso
        else None
    )

    grid_rows = []
    with (data_dir / "real_grid_ref_whu.csv").open("r", encoding="utf-8") as gf:
        for r in csv.DictReader(gf):
            grid_rows.append((r["timestamp_ist"], float(r["grid_freq_hz"])))

    ref_off = int(gt.get("true_ref_offset_sec", gt["t1_sec_in_003"]))
    t2 = int(gt["t2_sec_in_003"])
    pre_grid = [x[1] for x in grid_rows[ref_off : ref_off + 90]]
    post_grid = [x[1] for x in grid_rows[t2 - 4 : t2 - 4 + 90]]

    report = {
        "case_id": output["case_id"],
        "enf_dataset": gt["source_repo"],
        "real_audio_h1": gt["real_audio_h1"],
        "real_mains_ref": gt["real_mains_ref"],
        "real_negative_h0": gt["real_negative_h0"],
        "files_ingested": len(output["evidence_files"]),
        "events_extracted": len(output["events"]),
        "findings_count": len(findings),
        "alerts_count": len([f for f in findings if f["is_alert"]]),
        "controls_handled_count": len([f for f in findings if not f["is_alert"]]),
        "source_linkage_coverage_pct": linkage_pct,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": precision,
        "recall": recall,
        "false_alarm_rate_pct": false_alarm_rate_pct,
        "benign_wa_control_passed": benign_wa_ok,
        "real_h0_control_passed": h0_ok,
        "enf_harmonic_hz": enf_call.get("harmonic_used_hz"),
        "enf_correlation_r": enf_call.get("match", {}).get("correlation_r"),
        "enf_recovered_start_iso": matched_iso,
        "enf_timestamp_error_sec": ts_error_sec,
        "enf_detected_splice_sec": enf_call["splices"][0]["cut_sec"] if enf_call.get("splices") else None,
        "enf_call_snr_db": enf_call.get("snr_db_median"),
        "enf_h0_snr_db": enf_h0.get("snr_db_median"),
        "documented_failure_case": gt["documented_limitations"][0] if gt.get("documented_limitations") else None,
        "documented_scope_boundary": gt.get("documented_scope_boundary"),
        "runtime_ms": runtime_ms,
        "audit_chain_valid": audit_ok,
        "sample_findings": [
            {
                "finding_id": f["finding_id"],
                "category": f["category"],
                "confidence": f["confidence"],
                "is_alert": f["is_alert"],
                "summary": f["summary"],
                "locators": [f"{p['original_name']}@{p['locator']}" for p in f["evidence_pointers"]],
            }
            for f in findings
        ],
        "enf_plot_data": {
            "times_sec": enf_call.get("times_sec", []),
            "extracted_freqs_hz": enf_call.get("freqs_hz", []),
            "pre_ref_freqs_hz": pre_grid,
            "post_ref_freqs_hz": post_grid,
        },
    }

    report_path = results_dir / "benchmark_report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    rep = run_benchmark()
    summary = {k: v for k, v in rep.items() if k not in ("enf_plot_data", "sample_findings")}
    print(json.dumps(summary, indent=2))
