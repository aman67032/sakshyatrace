/**
 * Local Hinglish Cyber-Intent Classifier (pure TypeScript, 0 network calls, 0 API keys).
 *
 * Runs exact inference from the weights exported by `prototype/train_hinglish_intent.py`
 * (`frontend/src/data/hinglish_semantic_model.json`), scoring every chat message across
 * 5 classes in < 2 ms in both browser and Node.js serverless environments.
 *
 * Forensic honesty: outputs are always surfaced as UNCERTAIN AI leads for human review,
 * never as standalone court proof.
 */
import modelRaw from "@/data/hinglish_semantic_model.json";

export type SemanticIntentClass =
  | "BENIGN_CHAT"
  | "CODED_MONEY_DEMAND"
  | "COERCION_EXTORTION"
  | "EVIDENCE_TAMPER_INTENT"
  | "URGENT_PAYMENT_PRESSURE";

export interface SemanticIntentPrediction {
  modelId: string;
  predictedClass: SemanticIntentClass;
  probability: number;
  scores: Record<SemanticIntentClass, number>;
  isSuspiciousLead: boolean;
  matchedTerms: string[];
  cvMacroF1: number;
}

interface ExportedModel {
  model_id: string;
  classes: SemanticIntentClass[];
  word_vocab: Record<string, number>;
  word_idf: number[];
  char_vocab: Record<string, number>;
  char_idf: number[];
  word_offset: number;
  char_offset: number;
  coef: number[][];
  intercept: number[];
  cv_macro_f1: number;
  cv_benign_fp_rate: number;
}

const MODEL = modelRaw as ExportedModel;

function l2Normalize(counts: Map<number, number>, idf: number[]): Map<number, number> {
  const weighted = new Map<number, number>();
  let norm2 = 0;
  for (const [idx, cnt] of counts) {
    const val = (1 + Math.log(cnt)) * (idf[idx] ?? 1);
    weighted.set(idx, val);
    norm2 += val * val;
  }
  const norm = Math.sqrt(norm2);
  if (norm > 0) {
    for (const [idx, val] of weighted) {
      weighted.set(idx, val / norm);
    }
  }
  return weighted;
}

export function classifyHinglishIntent(
  text: string,
  minSuspiciousProb = 0.42
): SemanticIntentPrediction {
  const clean = text.toLowerCase().trim();
  const tokens = clean.match(/\b\w+\b/g) ?? [];

  // Word unigram + bigram counts
  const wordCounts = new Map<number, number>();
  const matchedTerms = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const u = tokens[i];
    const uIdx = MODEL.word_vocab[u];
    if (uIdx !== undefined) {
      wordCounts.set(uIdx, (wordCounts.get(uIdx) ?? 0) + 1);
      matchedTerms.add(u);
    }
    if (i + 1 < tokens.length) {
      const bi = `${u} ${tokens[i + 1]}`;
      const bIdx = MODEL.word_vocab[bi];
      if (bIdx !== undefined) {
        wordCounts.set(bIdx, (wordCounts.get(bIdx) ?? 0) + 1);
        matchedTerms.add(bi);
      }
    }
  }

  // char_wb (3..5) counts
  const charCounts = new Map<number, number>();
  for (const tok of tokens) {
    const padded = ` ${tok} `;
    for (let n = 3; n <= 5; n++) {
      for (let i = 0; i <= padded.length - n; i++) {
        const ng = padded.slice(i, i + n);
        const cIdx = MODEL.char_vocab[ng];
        if (cIdx !== undefined) {
          charCounts.set(cIdx, (charCounts.get(cIdx) ?? 0) + 1);
        }
      }
    }
  }

  const wVec = l2Normalize(wordCounts, MODEL.word_idf);
  const cVec = l2Normalize(charCounts, MODEL.char_idf);

  const logits = MODEL.classes.map((_, clsIdx) => {
    const row = MODEL.coef[clsIdx];
    let sum = MODEL.intercept[clsIdx] ?? 0;
    for (const [idx, val] of wVec) sum += (row[MODEL.word_offset + idx] ?? 0) * val;
    for (const [idx, val] of cVec) sum += (row[MODEL.char_offset + idx] ?? 0) * val;
    return sum;
  });

  const maxLogit = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - maxLogit));
  const denom = exps.reduce((a, b) => a + b, 0) || 1;
  const probs = exps.map((e) => e / denom);

  let bestIdx = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[bestIdx]) bestIdx = i;
  }

  const scores = {} as Record<SemanticIntentClass, number>;
  MODEL.classes.forEach((cls, idx) => {
    scores[cls] = Number(probs[idx].toFixed(4));
  });

  const predictedClass = MODEL.classes[bestIdx];
  const probability = scores[predictedClass];
  const isSuspiciousLead =
    predictedClass !== "BENIGN_CHAT" && probability >= minSuspiciousProb;

  return {
    modelId: MODEL.model_id,
    predictedClass,
    probability,
    scores,
    isSuspiciousLead,
    matchedTerms: [...matchedTerms].slice(0, 6),
    cvMacroF1: MODEL.cv_macro_f1,
  };
}
