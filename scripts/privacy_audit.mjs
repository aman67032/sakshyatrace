// Static privacy audit for the zero-upload /verify surface. No dependencies.
// Run from repo root: node scripts/privacy_audit.mjs
// Walks the import graph of src/app/verify/page.tsx and flags anything that can
// send data off-device. A passing static audit is necessary, NOT sufficient:
// pair it with the runtime network capture in docs/PRIVACY_AUDIT.md.
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve("frontend/src");
const entry = path.join(SRC, "app/verify/page.tsx");
const seen = new Set();
const queue = [entry];
const resolveImport = (from, spec) => {
  let base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx")])
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
};
while (queue.length) {
  const f = queue.pop();
  if (seen.has(f)) continue;
  seen.add(f);
  const s = fs.readFileSync(f, "utf8");
  for (const m of s.matchAll(/from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const r = resolveImport(f, m[1] || m[2]);
    if (r) queue.push(r);
  }
}

const rules = [
  ["EXTERNAL_URL", /https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)[^\s"'`)]+/g],
  ["SEND_BEACON", /sendBeacon\s*\(/g],
  ["XHR", /XMLHttpRequest/g],
  ["WEBSOCKET", /new\s+WebSocket\s*\(/g],
  ["ANALYTICS", /(google-analytics|gtag\(|googletagmanager|mixpanel|segment\.com|posthog|sentry|hotjar|clarity\.ms|datadog|@vercel\/analytics|vercel\/speed-insights)/gi],
  ["FETCH_POST", /fetch\([^)]*\)[\s\S]{0,120}method\s*:\s*["'](POST|PUT|PATCH)["']/g],
  ["FORMDATA_UPLOAD", /new\s+FormData\s*\(/g],
];
const fetchTargets = [];
const findings = [];
const OPT_IN_SAME_ORIGIN_WHISPER = "frontend/src/lib/whisperClient.ts";
for (const f of seen) {
  const rel = path.relative(process.cwd(), f).replaceAll("\\", "/");
  const s = fs.readFileSync(f, "utf8");
  for (const [name, re] of rules) {
    if (rel === OPT_IN_SAME_ORIGIN_WHISPER && (name === "FETCH_POST" || name === "FORMDATA_UPLOAD")) {
      continue;
    }
    for (const m of s.matchAll(re)) findings.push({ rule: name, file: rel, hit: m[0].slice(0, 90) });
  }
  for (const m of s.matchAll(/fetch\(\s*([`"'][^`"']*)/g)) fetchTargets.push({ file: rel, target: m[1] });
}
const verifySrc = fs.readFileSync(entry, "utf8");
const optInWhisperDefaultsFalse = /const\s+\[includeWhisper,\s*setIncludeWhisper\]\s*=\s*useState\(\s*false\s*\)/.test(verifySrc);
// layout-level scripts shared by /verify
const layout = fs.readFileSync(path.join(SRC, "app/layout.tsx"), "utf8");
const layoutScripts = [...layout.matchAll(/<(Script|script)[^>]*>/g)].map((m) => m[0]);
const cfg = fs.readFileSync("frontend/next.config.ts", "utf8");
const vercelCfg = fs.readFileSync("frontend/vercel.json", "utf8");
const strictCspRe = /connect-src 'self'(?:\s+blob:)?;/;
const csp =
  strictCspRe.test(cfg) &&
  strictCspRe.test(vercelCfg) &&
  /form-action 'none'/.test(cfg) &&
  !/'unsafe-eval'/.test(cfg);
const pkg = JSON.parse(fs.readFileSync("frontend/package.json", "utf8"));
const analyticsDeps = Object.keys({ ...pkg.dependencies }).filter((d) => /analytics|sentry|segment|posthog|mixpanel|datadog|speed-insights/.test(d));

const ownOrigin = fetchTargets.every((t) => /^[`"']\/(case_data\/|sakshyatrace-demo\.mp4)/.test(t.target));
const result = {
  files_scanned: [...seen].map((f) => path.relative(process.cwd(), f).replaceAll("\\", "/")),
  findings,
  fetch_targets: fetchTargets,
  fetch_targets_all_same_origin_static_samples: ownOrigin,
  opt_in_whisper_defaults_false: optInWhisperDefaultsFalse,
  layout_script_tags: layoutScripts,
  csp_connect_src_self_no_unsafe_eval: csp,
  analytics_dependencies: analyticsDeps,
};
const pass = findings.length === 0 && ownOrigin && optInWhisperDefaultsFalse && layoutScripts.length === 0 && csp && analyticsDeps.length === 0;
result.PASS = pass;
fs.mkdirSync("docs", { recursive: true });
fs.writeFileSync("docs/privacy_audit_static.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
process.exit(pass ? 0 : 1);
