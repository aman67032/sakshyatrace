/**
 * 100% Same-Origin Offline WASM OCR (tesseract.js) + Invoice Math Validator.
 *
 * All worker, WASM core, and language assets are served from `/ocr/*`
 * (0 external CDN calls, safe under CSP connect-src 'self' blob:).
 */

export interface InvoiceMathResult {
  checked: boolean;
  mismatch: boolean;
  subTotal: number | null;
  discount: number | null;
  tax: number | null;
  total: number | null;
  expectedTotal: number | null;
  detail: string | null;
}

export interface OcrHighlightBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
}

export interface OcrScanResult {
  modelId: string;
  meanConfidencePct: number;
  text: string;
  utr: string | null;
  claimedAmountInr: number | null;
  invoiceMath: InvoiceMathResult;
  highlights: OcrHighlightBox[];
}

const OCR_UTR_RE = /\b(?:UTR|UPI\s*(?:Ref|Txn|ID)?|Ref(?:erence)?\s*(?:No|ID|#)?|Txn\s*(?:ID|#)?)\s*[:#-]?\s*([A-Z0-9]{10,22}|\d{12})\b/i;
const LABELED_AMT_RE = (labelPattern: string) =>
  new RegExp(`(?:${labelPattern})[^0-9\\n]{0,20}(?:rs\\.?|inr|₹|\\$)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)`, "i");

function parseNum(raw: string): number | null {
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function checkInvoiceMath(text: string): InvoiceMathResult {
  const subM = LABELED_AMT_RE("sub\\s*total|subtotal").exec(text);
  const discM = LABELED_AMT_RE("discount|less").exec(text);
  const taxM = LABELED_AMT_RE("gst|tax|vat").exec(text);
  const totM = LABELED_AMT_RE("grand\\s*total|total\\s*amount|net\\s*payable|amount\\s*paid|\\btotal\\b").exec(text);

  const subTotal = subM ? parseNum(subM[1]) : null;
  const discount = discM ? parseNum(discM[1]) : 0;
  const tax = taxM ? parseNum(taxM[1]) : 0;
  const total = totM ? parseNum(totM[1]) : null;

  if (subTotal === null || total === null) {
    return {
      checked: false,
      mismatch: false,
      subTotal,
      discount,
      tax,
      total,
      expectedTotal: null,
      detail: null,
    };
  }

  const expected = Number((subTotal - (discount ?? 0) + (tax ?? 0)).toFixed(2));
  const diff = Math.abs(expected - total);
  const mismatch = diff > 1.0;
  return {
    checked: true,
    mismatch,
    subTotal,
    discount,
    tax,
    total,
    expectedTotal: expected,
    detail: mismatch
      ? `SubTotal ${subTotal.toFixed(2)} − Discount ${(discount ?? 0).toFixed(2)} + Tax ${(tax ?? 0).toFixed(2)} = ${expected.toFixed(2)}, but invoice shows ${total.toFixed(2)}.`
      : `Arithmetic consistent (${subTotal.toFixed(2)} − ${(discount ?? 0).toFixed(2)} + ${(tax ?? 0).toFixed(2)} = ${total.toFixed(2)}).`,
  };
}

export function parseOcrFinancials(
  text: string
): Pick<OcrScanResult, "utr" | "claimedAmountInr" | "invoiceMath"> {
  const utrM = OCR_UTR_RE.exec(text);
  const utr = utrM ? utrM[1].toUpperCase() : null;
  const totM = LABELED_AMT_RE("grand\\s*total|total\\s*amount|amount\\s*paid|paid|amount|\\btotal\\b").exec(text);
  const claimedAmountInr = totM ? parseNum(totM[1]) : null;
  return {
    utr,
    claimedAmountInr,
    invoiceMath: checkInvoiceMath(text),
  };
}

let sharedWorkerPromise: Promise<Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>> | null = null;

async function getSharedOcrWorker() {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      return createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr",
        langPath: "/ocr",
        gzip: true,
      });
    })().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

export async function runLocalOcrOnImage(imageUrl: string): Promise<OcrScanResult | null> {
  if (typeof window === "undefined") return null;
  const worker = await getSharedOcrWorker();
  const { data } = await worker.recognize(imageUrl);
  const text = data.text ?? "";
  const parsed = parseOcrFinancials(text);
  const highlights: OcrHighlightBox[] = [];
  const lines = (data as unknown as { lines?: Array<{ text?: string; confidence?: number; bbox?: { x0: number; y0: number; x1: number; y1: number } }> }).lines ?? [];
  for (const ln of lines) {
    const lt = ln.text ?? "";
    if (ln.bbox && (/(utr|upi|ref|txn|total|amount|rs\.?|inr|₹)/i.test(lt) || (parsed.utr && lt.toUpperCase().includes(parsed.utr)))) {
      highlights.push({
        text: lt.trim().slice(0, 80),
        x0: ln.bbox.x0,
        y0: ln.bbox.y0,
        x1: ln.bbox.x1,
        y1: ln.bbox.y1,
        confidence: Number((ln.confidence ?? 0).toFixed(1)),
      });
    }
  }
  return {
    modelId: "Tesseract-v5-LSTM-WASM",
    meanConfidencePct: Number((data.confidence ?? 0).toFixed(1)),
    text,
    ...parsed,
    highlights: highlights.slice(0, 8),
  };
}
