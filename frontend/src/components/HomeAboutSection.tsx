"use client";

import React from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { useLanguage } from "@/lib/i18n";

export function HomeAboutSection() {
  const { locale } = useLanguage();
  const isHi = locale === "hi";

  // Sample ENF curve coordinates plotted inside SVG viewBox 0..640 x 0..220
  // Reference 50 Hz grid trace (dashed)
  const refPath =
    "M 56 122 C 95 112, 125 96, 165 104 C 205 112, 235 130, 275 118 C 315 106, 345 92, 385 98 C 425 104, 465 128, 505 116 C 545 104, 575 94, 614 102";

  // Recorded audio trace closely matching reference until splice jump at 91.0s (x=335)
  const clipLeftPath =
    "M 56 124 C 95 114, 125 98, 165 105 C 205 113, 235 131, 275 119 C 305 110, 322 103, 335 100";
  const clipRightPath =
    "M 335 152 C 355 144, 372 132, 395 122 C 428 108, 465 130, 505 118 C 545 105, 575 95, 614 104";

  return (
    <section
      id="about"
      aria-labelledby="home-about-heading"
      className="relative z-10 scroll-mt-14 border-t border-[#BFD3E6] bg-[#F4F1EA]"
    >
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        {/* Header Row */}
        <div className="flex flex-col gap-6 border-b border-[#BFD3E6] pb-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#455972]">
              {isHi ? "SakshyaTrace परिचय" : "About SakshyaTrace"}
            </p>
            <h2
              id="home-about-heading"
              className="mt-2 text-2xl font-bold tracking-tight text-[#0B1F3B] sm:text-3xl"
            >
              {isHi
                ? "डिजिटल साक्ष्य की जांच, बिना स्रोत से नाता तोड़े"
                : "Verify digital evidence without breaking the chain to its source"}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#223854] sm:text-base">
              {isHi
                ? "SakshyaTrace भुगतान रसीदें, WhatsApp चैट, बैंक स्टेटमेंट, कॉल रिकॉर्डिंग और वीडियो को एक साथ क्रॉस-चेक करता है—हर चेतावनी को सीधे उसकी मूल SHA-256 फ़ाइल से जोड़ता है।"
                : "SakshyaTrace cross-checks payment receipts, WhatsApp exports, bank CSVs, audio recordings, and video together — linking every alert straight back to its raw SHA-256 source file."}
            </p>
            <p className="mt-2.5 text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "नागरिक इसे बिना सर्वर अपलोड किए सीधे ब्राउज़र में त्वरित जांच के लिए उपयोग कर सकते हैं (स्थानीय ऑडियो सीमा ~3.8 मिनट), जबकि अधिकृत अधिकारी केस वर्कबेंच में फ़ाइलों की समीक्षा, पुष्टि या अस्वीकृति और ड्राफ़्ट BSA धारा 63(4) रिपोर्ट तैयार कर सकते हैं।"
                : "Citizens can run private, zero-upload checks directly in the browser to flag edited PDFs, mismatched UTR amounts, exposed metadata, and candidate audio/video splices before calling 1930. Authorized officers can sign in to the Case Workbench to organize vault files, confirm or reject findings, and export a draft BSA Sec. 63(4) review worksheet."}
            </p>
            <p className="mt-2 font-mono text-xs text-[#455972]">
              {isHi
                ? "दायरा: ब्राउज़र में ~3.8 मिनट ऑडियो सीमा · स्वचालित कोर्ट फ़ाइलिंग, लाइव बैंक/ग्रिड फ़ीड और पूर्ण अधिकारी RBAC अभी लक्षित डिज़ाइन हैं।"
                : "Scope: ~3.8 min local browser audio cap · Automated court filing, live bank/grid connectors, and full officer RBAC are marked Target design."}
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-center justify-center md:pr-4">
            <BrandLogo className="h-40 w-40 sm:h-48 sm:w-48" tone="dark" />
            <span className="mt-2 text-lg font-bold tracking-tight text-[#0B1F3B] sm:text-xl">
              SakshyaTrace
            </span>
          </div>
        </div>

        {/* 3 Core Facts + Real Illustrations */}
        <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3">
          <article className="flex flex-col">
            <figure className="overflow-hidden rounded-md border border-[#BFD3E6] bg-[#E5EEF6]">
              <img
                src="/illustrations/citizen-shield-hero.jpg"
                alt="Payment receipt inspected alongside bank ledger records"
                className="aspect-[16/10] w-full object-cover"
              />
            </figure>
            <p className="mt-3 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#455972]">
              {isHi ? "क्रॉस-चेक" : "Cross-check"}
            </p>
            <h3 className="mt-1 text-lg font-bold text-[#0B1F3B]">
              {isHi ? "रसीद बदलती है, लेज़र नहीं।" : "Receipts change. Ledgers do not."}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "जब चैट में ₹45,000 दिखता है और बैंक CSV में उसी UTR पर ₹4,500 दर्ज हो, तो SakshyaTrace सटीक पंक्ति और PDF संपादन संकेत साथ दिखाता है।"
                : "When a chat claims Rs 45,000 and the bank CSV shows Rs 4,500 on the same UTR, SakshyaTrace flags the exact row and PDF edit metadata side by side."}
            </p>
            <p className="mt-2 font-mono text-xs text-[#455972]">
              8 / 8 source linkage across CASE-SYN-001
            </p>
          </article>

          <article className="flex flex-col">
            <figure className="overflow-hidden rounded-md border border-[#BFD3E6] bg-[#E5EEF6]">
              <img
                src="/illustrations/money-trail-flow.jpg"
                alt="Illustration of digital evidence flow and locked money trail records"
                className="aspect-[16/10] w-full object-cover"
              />
            </figure>
            <p className="mt-3 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#455972]">
              {isHi ? "संरक्षण श्रृंखला" : "Chain of custody"}
            </p>
            <h3 className="mt-1 text-lg font-bold text-[#0B1F3B]">
              {isHi ? "लॉक बाइट्स। स्पष्ट श्रृंखला।" : "Locked bytes. Clear chain."}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "प्रत्येक रसीद, चैट, बैंक CSV, ऑडियो और वीडियो को इनटेक पर रीड-ओनली SHA-256 फ़िंगरप्रिंट मिलता है। त्वरित जांच आपके डिवाइस पर होती है।"
                : "Every receipt, chat export, bank CSV, audio clip, and video receives a read-only SHA-256 fingerprint on intake. Quick checks run locally in your browser."}
            </p>
            <p className="mt-2 font-mono text-xs text-[#455972]">
              Append-only review chain · ~3.8 min audio cap
            </p>
          </article>

          <article className="flex flex-col">
            <figure className="overflow-hidden rounded-md border border-[#BFD3E6] bg-[#E5EEF6]">
              <img
                src="/illustrations/workbench-vault-gate.jpg"
                alt="Structured legal dossier ready for officer review"
                className="aspect-[16/10] w-full object-cover"
              />
            </figure>
            <p className="mt-3 flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#455972]">
              <span>BSA Sec. 63(4)</span>
              <span className="rounded border border-[#BFD3E6] bg-[#BFD3E6] px-1.5 py-0.5 text-[10px] font-semibold text-[#0B1F3B]">
                {isHi ? "लक्षित डिज़ाइन" : "Target design"}
              </span>
            </p>
            <h3 className="mt-1 text-lg font-bold text-[#0B1F3B]">
              {isHi ? "समीक्षा के लिए तैयार ड्राफ़्ट।" : "Structured for officer review."}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "ड्राफ़्ट वर्कशीट में SHA-256 हैश और डिवाइस विवरण पहले से भरे जाते हैं। स्वचालित कोर्ट फ़ाइलिंग और लाइव बैंक/ग्रिड कनेक्टर अभी लक्षित डिज़ाइन हैं।"
                : "Draft worksheet pre-fills SHA-256 digests and device fields for manual review and signature. Automated filing and live bank/grid feeds are Target design."}
            </p>
            <p className="mt-2 font-mono text-xs text-[#455972]">
              Draft Part A &amp; Part B schedule export
            </p>
          </article>
        </div>

        {/* Forensic Graph: 50 Hz ENF Mains Frequency Discontinuity */}
        <div className="mt-12 grid grid-cols-1 items-center gap-8 border-t border-[#BFD3E6] pt-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#455972]">
              {isHi ? "ENF 50 Hz विश्लेषण" : "ENF 50 Hz analysis"}
            </p>
            <h3 className="mt-2 text-xl font-bold tracking-tight text-[#0B1F3B] sm:text-2xl">
              {isHi
                ? "ऑडियो के भीतर छिपी बिजली ग्रिड आवृत्ति"
                : "Spotting cuts using the power grid inside audio"}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-[#223854]">
              {isHi
                ? "जब किसी रिकॉर्डिंग का मेटाडेटा हटा दिया जाता है, तो 50, 100 और 150 Hz इलेक्ट्रिक नेटवर्क फ़्रीक्वेंसी (ENF) को संदर्भ ग्रिड लॉग से मिलाकर संभावित कट या स्प्लाइस जंप की पहचान की जाती है।"
                : "When metadata is stripped from an indoor recording, 50, 100, and 150 Hz Electric Network Frequency signals align the clip against a reference grid log and flag candidate splice jumps."}
            </p>

            <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[#BFD3E6] pt-4 text-xs">
              <div>
                <dt className="font-mono text-[#455972]">ENF-WHU H1/003.wav</dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-[#0B1F3B]">
                  r = 0.9489
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[#455972]">
                  {isHi ? "संभावित कट बिंदु" : "Candidate splice"}
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-[#940400]">
                  91.0 s jump
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[#455972]">
                  {isHi ? "स्थानीय ऑडियो सीमा" : "Browser audio cap"}
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-[#0B1F3B]">
                  ~3.8 min
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[#455972]">
                  {isHi ? "संदर्भ ग्रिड" : "Nominal grid"}
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-bold text-[#0B1F3B]">
                  50 Hz / 100 Hz
                </dd>
              </div>
            </dl>
          </div>

          <figure className="overflow-hidden rounded-md border border-[#BFD3E6] bg-[#E5EEF6]/60 p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <span className="font-semibold text-[#0B1F3B]">
                50 Hz ENF Alignment vs. Reference Log (Illustrative)
              </span>
              <div className="flex items-center gap-3 text-[#223854]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 bg-[#0B1F3B]" />
                  Audio clip
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 border-t border-dashed border-[#455972]" />
                  Grid ref
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#940400]">
                  <span className="h-2 w-2 rounded-full bg-[#940400]" />
                  Splice (91s)
                </span>
              </div>
            </div>

            <svg
              viewBox="0 0 640 220"
              className="h-auto w-full"
              role="img"
              aria-label="50 Hz ENF graph comparing recorded audio against reference grid with a discontinuity jump at 91 seconds"
            >
              {/* Horizontal grid lines */}
              {[40, 80, 120, 160].map((y) => (
                <line
                  key={y}
                  x1="56"
                  y1={y}
                  x2="614"
                  y2={y}
                  stroke="#BFD3E6"
                  strokeWidth="1"
                />
              ))}

              {/* Y-axis labels */}
              <g fill="#455972" fontSize="10" fontFamily="monospace" textAnchor="end">
                <text x="48" y="43">50.06</text>
                <text x="48" y="83">50.02</text>
                <text x="48" y="123">49.98</text>
                <text x="48" y="163">49.94</text>
              </g>

              {/* X-axis labels */}
              <g fill="#455972" fontSize="10" fontFamily="monospace" textAnchor="middle">
                <text x="56" y="196">0s</text>
                <text x="195" y="196">45s</text>
                <text x="335" y="196" fill="#940400" fontWeight="bold">91s</text>
                <text x="475" y="196">135s</text>
                <text x="614" y="196">180s</text>
              </g>

              {/* Splice vertical highlight line */}
              <line
                x1="335"
                y1="28"
                x2="335"
                y2="178"
                stroke="#940400"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />

              {/* Reference grid trace */}
              <path
                d={refPath}
                fill="none"
                stroke="#455972"
                strokeWidth="1.8"
                strokeDasharray="5 4"
              />

              {/* Audio ENF trace before & after discontinuity */}
              <path
                d={clipLeftPath}
                fill="none"
                stroke="#0B1F3B"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d={clipRightPath}
                fill="none"
                stroke="#0B1F3B"
                strokeWidth="2.6"
                strokeLinecap="round"
              />

              {/* Vertical discontinuity jump indicator */}
              <line
                x1="335"
                y1="100"
                x2="335"
                y2="152"
                stroke="#940400"
                strokeWidth="2.5"
              />
              <circle cx="335" cy="100" r="4" fill="#940400" />
              <circle cx="335" cy="152" r="4" fill="#940400" />
              <rect x="344" y="142" width="110" height="20" rx="3" fill="#F9E6E5" stroke="#940400" strokeWidth="0.8" />
              <text
                x="399"
                y="155"
                fill="#940400"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="bold"
                textAnchor="middle"
              >
                Jump @ 91.0 s
              </text>
            </svg>
          </figure>
        </div>
      </div>
    </section>
  );
}
