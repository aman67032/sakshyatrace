import { NextResponse } from "next/server";
import { deleteEnfReference, listEnfReferences, saveEnfReference } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { storage: "local_only", references: [], detail: "DATABASE_URL not configured; using browser local archive." },
      { status: 200 }
    );
  }
  try {
    const references = await listEnfReferences();
    return NextResponse.json({ storage: "neon", references });
  } catch (err) {
    return NextResponse.json(
      {
        storage: "local_only",
        references: [],
        detail: err instanceof Error ? err.message : "Could not load Neon ENF references.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { detail: "DATABASE_URL is not configured; save locally in browser instead." },
      { status: 503 }
    );
  }
  try {
    const body = (await req.json()) as {
      label?: string;
      start_ist?: string;
      end_ist?: string;
      harmonic_hz?: number;
      snr_db?: number;
      freqs?: unknown;
      source_name?: string;
      source_sha256?: string;
    };

    const label = String(body.label ?? "").trim().slice(0, 120);
    if (label.length < 2) {
      return NextResponse.json({ detail: "Provide a descriptive label (min 2 chars)." }, { status: 400 });
    }
    const startIst = String(body.start_ist ?? "").trim();
    if (!startIst || !Number.isFinite(Date.parse(startIst))) {
      return NextResponse.json({ detail: "Invalid start_ist timestamp." }, { status: 400 });
    }
    if (!Array.isArray(body.freqs) || body.freqs.length < 30 || body.freqs.length > 14400) {
      return NextResponse.json(
        { detail: "ENF trace must contain between 30 and 14,400 samples (30 sec – 4 hrs)." },
        { status: 400 }
      );
    }
    const freqs = body.freqs.map((v) => Number(v));
    if (freqs.some((v) => !Number.isFinite(v) || v < 49.4 || v > 50.6)) {
      return NextResponse.json(
        { detail: "ENF frequency samples must be valid 50 Hz values (49.40–50.60 Hz)." },
        { status: 400 }
      );
    }
    const snrDb = Number(body.snr_db ?? 0);
    if (!Number.isFinite(snrDb) || snrDb < 5) {
      return NextResponse.json(
        { detail: "Signal SNR is too low (< 5 dB) to store as a reliable reference window." },
        { status: 400 }
      );
    }
    const harmonicHz = Number(body.harmonic_hz ?? 100);
    const endIst =
      body.end_ist && Number.isFinite(Date.parse(body.end_ist))
        ? String(body.end_ist)
        : new Date(Date.parse(startIst) + freqs.length * 1000).toISOString();

    const saved = await saveEnfReference({
      label,
      start_ist: startIst,
      end_ist: endIst,
      harmonic_hz: Number.isFinite(harmonicHz) ? Math.round(harmonicHz) : 100,
      snr_db: Number(snrDb.toFixed(2)),
      freqs,
      source_name: String(body.source_name ?? "reference_media").slice(0, 140),
      source_sha256: String(body.source_sha256 ?? "").slice(0, 64),
    });

    return NextResponse.json({ storage: "neon", reference: saved }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to save ENF reference." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ detail: "DATABASE_URL not configured." }, { status: 503 });
  }
  const { searchParams } = new URL(req.url);
  const id = (searchParams.get("id") ?? "").trim();
  if (!id || !/^ENF-[A-Z0-9]{6,16}$/.test(id)) {
    return NextResponse.json({ detail: "Invalid ENF reference id." }, { status: 400 });
  }
  try {
    const deleted = await deleteEnfReference(id);
    if (!deleted) {
      return NextResponse.json({ detail: "Reference not found." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to delete ENF reference." },
      { status: 500 }
    );
  }
}
