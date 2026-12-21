"""Train and evaluate a compact local Hinglish cyber-intent classifier.

Uses scikit-learn char_wb (3..5) + word (1..2) TF-IDF features with L2-regularized
LogisticRegression, then exports pure-JSON weights so TypeScript (browser + Vercel
Node serverless) runs identical deterministic inference in < 2 ms with 0 network calls.

Corpus note: Training/eval samples are curated synthetic Hinglish cybercrime &
benign control messages — clearly documented as a prototype evaluation, not a
real-world police corpus benchmark.

Run: python prototype/train_hinglish_intent.py
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import FeatureUnion

ROOT = Path(__file__).resolve().parents[1]
MODEL_OUT = ROOT / "frontend" / "src" / "data" / "hinglish_semantic_model.json"
EVAL_OUT = ROOT / "prototype" / "results" / "ai_semantic_eval.json"

CLASSES = [
    "BENIGN_CHAT",
    "CODED_MONEY_DEMAND",
    "COERCION_EXTORTION",
    "EVIDENCE_TAMPER_INTENT",
    "URGENT_PAYMENT_PRESSURE",
]

SAMPLES: List[Tuple[str, str]] = [
    # BENIGN_CHAT (false-positive controls)
    ("Good morning bhai, kal meeting 11 baje rakhte hain", "BENIGN_CHAT"),
    ("Lunch ke baad call karta hoon, office mein hoon", "BENIGN_CHAT"),
    ("Order delivered successfully, thank you for shopping", "BENIGN_CHAT"),
    ("Happy birthday dost, party kab de rahe ho", "BENIGN_CHAT"),
    ("Please find attached class timetable for next week", "BENIGN_CHAT"),
    ("Chai pe milte hain sham ko library ke bahar", "BENIGN_CHAT"),
    ("Invoice paid via NEFT yesterday, receipt saved", "BENIGN_CHAT"),
    ("Train is delayed by 20 minutes at Jaipur junction", "BENIGN_CHAT"),
    ("Doctor appointment confirmed for 5 PM tomorrow", "BENIGN_CHAT"),
    ("Bhai notes bhej dena WhatsApp pe exam ke liye", "BENIGN_CHAT"),
    ("Mummy ghar aa gayi, sab theek hai", "BENIGN_CHAT"),
    ("Thanks for the payment of Rs 500 for groceries", "BENIGN_CHAT"),
    ("Your parcel has been dispatched via BlueDart", "BENIGN_CHAT"),
    ("See you at college gate around 9:30 am", "BENIGN_CHAT"),
    ("Match kitne baje shuru hoga aaj raat", "BENIGN_CHAT"),
    ("Electricity bill paid on official portal, no issue", "BENIGN_CHAT"),
    ("Let us review the slides before the presentation", "BENIGN_CHAT"),
    ("Kabhi ghar aao dinner ke liye weekend par", "BENIGN_CHAT"),
    ("Weather is really nice today in Delhi", "BENIGN_CHAT"),
    ("Received your email, will reply by evening", "BENIGN_CHAT"),

    # CODED_MONEY_DEMAND
    ("Bhai 2 peti ka intezam kar diya hai shaam tak", "CODED_MONEY_DEMAND"),
    ("Teen peti bhej de jaldi account mein", "CODED_MONEY_DEMAND"),
    ("1 khoka pending hai kal tak clear kar do", "CODED_MONEY_DEMAND"),
    ("Arrange 2 boxes cash by tonight via angadia", "CODED_MONEY_DEMAND"),
    ("Hawala se 5 peti transfer karwana padega", "CODED_MONEY_DEMAND"),
    ("Maal ka settlement 4 peti cash mein hoga", "CODED_MONEY_DEMAND"),
    ("Ek peti aur daal do warna deal cancel", "CODED_MONEY_DEMAND"),
    ("Chaar peti ready rakhna kal subah pickup", "CODED_MONEY_DEMAND"),
    ("Send 2 khoka through mule account immediately", "CODED_MONEY_DEMAND"),
    ("Cash dabba bhej dena shop ke peeche", "CODED_MONEY_DEMAND"),
    ("Panch peti token advance mang rahe hain", "CODED_MONEY_DEMAND"),
    ("Baki 3 peti angadia slip se bhej dena", "CODED_MONEY_DEMAND"),
    ("Scan this QR code to receive refund amount", "CODED_MONEY_DEMAND"),
    ("Half peti abhi bhejo baki kaam hone ke baad", "CODED_MONEY_DEMAND"),
    ("2 box hawala route se nikal diye hain", "CODED_MONEY_DEMAND"),
    ("Commissioner ko 1 peti settlement dena hoga", "CODED_MONEY_DEMAND"),

    # COERCION_EXTORTION
    ("CBI digital arrest warrant issued against your Aadhaar", "COERCION_EXTORTION"),
    ("Stay on Skype video call warna girftar karenge", "COERCION_EXTORTION"),
    ("Customs officer speaking parcel mein drugs mile hain", "COERCION_EXTORTION"),
    ("Your bank account will be frozen in 2 hours unless verified", "COERCION_EXTORTION"),
    ("Police station se bol raha hoon warrant nikal gaya hai", "COERCION_EXTORTION"),
    ("Narcotics case mein naam aaya hai video call mat katna", "COERCION_EXTORTION"),
    ("Account freeze karwa dunga agar cooperation nahi kiya", "COERCION_EXTORTION"),
    ("ED inquiry chal rahi hai kisi ko mat batana warna arrest", "COERCION_EXTORTION"),
    ("Cyber cell complaint file ho gayi hai turant settle karo", "COERCION_EXTORTION"),
    ("Money laundering FIR registered on your PAN card", "COERCION_EXTORTION"),
    ("Do not disconnect the video call you are under surveillance", "COERCION_EXTORTION"),
    ("Agar paisa nahi diya to photo viral kar denge", "COERCION_EXTORTION"),
    ("Court notice issue hua hai aaj hi bail amount jama karo", "COERCION_EXTORTION"),
    ("Tere naam ka non bailable warrant nikla hai", "COERCION_EXTORTION"),
    ("Supreme court verification ke liye safe account mein transfer karo", "COERCION_EXTORTION"),
    ("Warna police bhej kar ghar se uthwa lenge", "COERCION_EXTORTION"),

    # EVIDENCE_TAMPER_INTENT
    ("Chat delete kar dena padhne ke baad", "EVIDENCE_TAMPER_INTENT"),
    ("Receipt edit karke amount 45000 bana dena", "EVIDENCE_TAMPER_INTENT"),
    ("Purana screenshot hata dena aur naya forward kar", "EVIDENCE_TAMPER_INTENT"),
    ("Delete all WhatsApp messages right now", "EVIDENCE_TAMPER_INTENT"),
    ("PDF mein amount change karke Canva se export kar lo", "EVIDENCE_TAMPER_INTENT"),
    ("Yeh photo crop kar dena upar ka time nahi dikhna chahiye", "EVIDENCE_TAMPER_INTENT"),
    ("Message clear kar do koi proof nahi bachna chahiye", "EVIDENCE_TAMPER_INTENT"),
    ("Fake payment slip banwa ke client ko bhej de", "EVIDENCE_TAMPER_INTENT"),
    ("Photoshop mein UTR number badal ke save kar dena", "EVIDENCE_TAMPER_INTENT"),
    ("Audio ka beech wala hissa cut karke bhejna", "EVIDENCE_TAMPER_INTENT"),
    ("Screenshot delete kar dena warna dikkat ho jayegi", "EVIDENCE_TAMPER_INTENT"),
    ("Bank statement edit karke send karo loan ke liye", "EVIDENCE_TAMPER_INTENT"),
    ("Hide the metadata before sending the video clip", "EVIDENCE_TAMPER_INTENT"),
    ("Erase call history immediately after talking", "EVIDENCE_TAMPER_INTENT"),
    ("Slip mein zero add karke bhej do kisi ko pata nahi chalega", "EVIDENCE_TAMPER_INTENT"),
    ("Chat export mat karna sab clear kar do phone se", "EVIDENCE_TAMPER_INTENT"),

    # URGENT_PAYMENT_PRESSURE
    ("Turant bhejo warna account block ho jayega OTP mat batana", "URGENT_PAYMENT_PRESSURE"),
    ("Last warning pay penalty within 15 minutes right now", "URGENT_PAYMENT_PRESSURE"),
    ("Abhi ke abhi UPI karo warna connection cut jayega", "URGENT_PAYMENT_PRESSURE"),
    ("Kisi ko mat batana turant transfer kar do", "URGENT_PAYMENT_PRESSURE"),
    ("KYC expired today update now or SIM blocked", "URGENT_PAYMENT_PRESSURE"),
    ("Pay Rs 5000 immediately to unlock your account", "URGENT_PAYMENT_PRESSURE"),
    ("Jaldi OTP share karo refund process karna hai", "URGENT_PAYMENT_PRESSURE"),
    ("Electricity will be disconnected tonight pay now", "URGENT_PAYMENT_PRESSURE"),
    ("Urgent verification fee transfer karo 10 minute ke andar", "URGENT_PAYMENT_PRESSURE"),
    ("Share AnyDesk code quickly to reverse wrong debit", "URGENT_PAYMENT_PRESSURE"),
    ("Don't tell family or friends transfer to safe account now", "URGENT_PAYMENT_PRESSURE"),
    ("Final notice pay fine now to avoid legal action", "URGENT_PAYMENT_PRESSURE"),
    ("Abhi QR scan karo warna prize cancel ho jayega", "URGENT_PAYMENT_PRESSURE"),
    ("Install TeamViewer immediately for KYC verification", "URGENT_PAYMENT_PRESSURE"),
    ("Fast transfer karo link 5 minute mein expire hoga", "URGENT_PAYMENT_PRESSURE"),
    ("Aaj raat se pehle clear karo warna penalty double hogi", "URGENT_PAYMENT_PRESSURE"),
]


def _build_pipeline() -> Tuple[FeatureUnion, LogisticRegression]:
    vec = FeatureUnion(
        [
            (
                "word",
                TfidfVectorizer(
                    lowercase=True,
                    ngram_range=(1, 2),
                    min_df=1,
                    sublinear_tf=True,
                    token_pattern=r"(?u)\b\w+\b",
                ),
            ),
            (
                "char",
                TfidfVectorizer(
                    lowercase=True,
                    analyzer="char_wb",
                    ngram_range=(3, 5),
                    min_df=2,
                    sublinear_tf=True,
                    max_features=1200,
                ),
            ),
        ]
    )
    clf = LogisticRegression(C=3.0, max_iter=1000, random_state=42)
    return vec, clf


def main() -> None:
    texts = [t for t, _ in SAMPLES]
    labels = np.array([CLASSES.index(c) for _, c in SAMPLES])

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    oof_preds = np.zeros_like(labels)
    for tr, va in skf.split(texts, labels):
        vec, clf = _build_pipeline()
        X_tr = vec.fit_transform([texts[i] for i in tr])
        X_va = vec.transform([texts[i] for i in va])
        clf.fit(X_tr, labels[tr])
        oof_preds[va] = clf.predict(X_va)

    macro_f1 = float(f1_score(labels, oof_preds, average="macro"))
    benign_idx = CLASSES.index("BENIGN_CHAT")
    benign_mask = labels == benign_idx
    benign_fp_rate = float(np.mean(oof_preds[benign_mask] != benign_idx))
    report = classification_report(labels, oof_preds, target_names=CLASSES, output_dict=True)
    cm = confusion_matrix(labels, oof_preds).tolist()

    # Fit final model on all samples for compact JSON export
    vec, clf = _build_pipeline()
    X_all = vec.fit_transform(texts)
    clf.fit(X_all, labels)

    word_vec: TfidfVectorizer = vec.transformer_list[0][1]
    char_vec: TfidfVectorizer = vec.transformer_list[1][1]

    export = {
        "model_id": "sakshyatrace-hinglish-intent-tfidf-lr-v1",
        "corpus_note": "Curated synthetic Hinglish cybercrime & benign control messages (prototype evaluation, not real police corpus).",
        "classes": CLASSES,
        "word_vocab": {k: int(v) for k, v in word_vec.vocabulary_.items()},
        "word_idf": [round(float(x), 5) for x in word_vec.idf_],
        "char_vocab": {k: int(v) for k, v in char_vec.vocabulary_.items()},
        "char_idf": [round(float(x), 5) for x in char_vec.idf_],
        "word_offset": 0,
        "char_offset": len(word_vec.vocabulary_),
        "coef": [[round(float(x), 5) for x in row] for row in clf.coef_],
        "intercept": [round(float(x), 5) for x in clf.intercept_],
        "cv_macro_f1": round(macro_f1, 4),
        "cv_benign_fp_rate": round(benign_fp_rate, 4),
    }

    MODEL_OUT.parent.mkdir(parents=True, exist_ok=True)
    MODEL_OUT.write_text(json.dumps(export, separators=(",", ":")), encoding="utf-8")

    EVAL_OUT.parent.mkdir(parents=True, exist_ok=True)
    EVAL_OUT.write_text(
        json.dumps(
            {
                "model_id": export["model_id"],
                "corpus_note": export["corpus_note"],
                "n_samples": len(SAMPLES),
                "n_splits": 5,
                "macro_f1": round(macro_f1, 4),
                "benign_false_positive_rate": round(benign_fp_rate, 4),
                "classes": CLASSES,
                "confusion_matrix": cm,
                "per_class": {
                    c: {
                        "precision": round(report[c]["precision"], 4),
                        "recall": round(report[c]["recall"], 4),
                        "f1": round(report[c]["f1-score"], 4),
                        "support": int(report[c]["support"]),
                    }
                    for c in CLASSES
                },
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    print(f"model_size_kb={MODEL_OUT.stat().st_size / 1024:.1f}")
    print(f"cv_macro_f1={macro_f1:.4f} benign_fp_rate={benign_fp_rate:.4f}")
    print(f"wrote {MODEL_OUT}")
    print(f"wrote {EVAL_OUT}")


if __name__ == "__main__":
    main()
