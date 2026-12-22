"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type Locale = "en" | "hi";

interface LanguageContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
}

const dict: Record<Locale, Record<string, string>> = {
  en: {
    brand: "SakshyaTrace",
    privacyPill: "Local only",
    about: "About",
    scanAndVerify: "Scan & Verify",
    investigateEvidence: "Investigate Evidence",
    homeEyebrow: "Evidence Verification",
    homeTitle: "Verify a file or review a case",
    homeSubtitle:
      "Run a local file check in your browser, or sign in to the case workbench.",
    door1Tag: "Open access · Local browser",
    door1Title: "SCAN & VERIFY",
    door1Desc:
      "Inspect a photo, PDF, audio clip, or video for edit indicators. Runs locally in this browser.",
    door1Action: "Start file check",
    door2Tag: "Authorized officers · Sign in",
    door2Title: "INVESTIGATE EVIDENCE",
    door2Desc:
      "Review case files, confirm or reject flagged findings, and export a draft report.",
    door2Action: "Open workbench",
    audioCapNotice: "Audio cap ~3.8 min",
    targetDesign: "Target design",
    helplineLabel: "Cyber fraud helpline:",
    helplineNumber: "1930",
    helplinePortal: "cybercrime.gov.in",
    footerScope:
      "Audio cap ~3.8 min · Target design marks planned features",
    moreDetails: "More details",
    hideDetails: "Hide details",
    whatToDoNext: "Next steps",
    fileFingerprint: "SHA-256 hash",
    photoAudioVideo: "Photo, audio, video",
    addToCase: "Add to case",
  },
  hi: {
    brand: "SakshyaTrace",
    privacyPill: "ऑन-डिवाइस",
    about: "परिचय",
    scanAndVerify: "स्कैन और सत्यापन",
    investigateEvidence: "साक्ष्य जांच",
    homeEyebrow: "साक्ष्य सत्यापन",
    homeTitle: "फ़ाइल जांचें या केस खोलें",
    homeSubtitle:
      "ब्राउज़र में स्थानीय फ़ाइल जांच करें, या केस वर्कबेंच में साइन इन करें।",
    door1Tag: "सभी के लिए · स्थानीय ब्राउज़र",
    door1Title: "स्कैन और सत्यापन",
    door1Desc:
      "फ़ोटो, PDF, ऑडियो क्लिप या वीडियो में छेड़छाड़ के संकेत जांचें। प्रक्रिया इसी ब्राउज़र में चलती है।",
    door1Action: "फ़ाइल जांच शुरू करें",
    door2Tag: "अधिकृत अधिकारी · साइन इन",
    door2Title: "साक्ष्य जांच",
    door2Desc:
      "केस फ़ाइलें देखें, चिह्नित निष्कर्षों की पुष्टि या अस्वीकृति करें, और ड्राफ़्ट रिपोर्ट निकालें।",
    door2Action: "वर्कबेंच खोलें",
    audioCapNotice: "ऑडियो सीमा ~3.8 मि.",
    targetDesign: "Target design",
    helplineLabel: "साइबर धोखाधड़ी हेल्पलाइन:",
    helplineNumber: "1930",
    helplinePortal: "cybercrime.gov.in",
    footerScope:
      "ऑडियो सीमा ~3.8 मि. · Target design नियोजित सुविधाएं दर्शाता है",
    moreDetails: "अधिक विवरण",
    hideDetails: "विवरण छिपाएं",
    whatToDoNext: "आगे क्या करें",
    fileFingerprint: "SHA-256 हैश",
    photoAudioVideo: "फ़ोटो, ऑडियो, वीडियो",
    addToCase: "केस में जोड़ें",
  },
};

const LanguageContext = createContext<LanguageContextValue>({
  locale: "en",
  setLocale: () => {},
  t: (key) => dict.en[key] ?? key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("sakshya_locale");
      if (saved === "hi" || saved === "en") setLocaleState(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem("sakshya_locale", next);
    } catch {
      // ignore storage errors
    }
  };

  const t = (key: string) => dict[locale][key] ?? dict.en[key] ?? key;

  return (
    <LanguageContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
