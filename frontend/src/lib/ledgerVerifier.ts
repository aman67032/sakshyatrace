/**
 * Pluggable UTR Ledger Verification seam.
 *
 * No silent mocks: live NPCI / I4C 1930 payment-rail verification requires
 * institutional mTLS credentials. Without them, AuthorizedRailLedgerVerifier
 * explicitly reports UNCONFIGURED.
 */
import type { BankLedgerEntry } from "@/lib/forensicScanner";

export type LedgerCheckResult =
  | {
      status: "MATCH";
      utr: string;
      ledgerEntry: BankLedgerEntry;
    }
  | {
      status: "AMOUNT_MISMATCH";
      utr: string;
      claimedInr: number;
      ledgerEntry: BankLedgerEntry;
    }
  | {
      status: "NOT_FOUND_IN_LEDGER";
      utr: string;
      reason: string;
    }
  | {
      status: "UNCONFIGURED";
      utr: string;
      reason: string;
    };

export interface LedgerVerifier {
  readonly name: string;
  verifyUtr(utr: string, claimedInr: number | null): LedgerCheckResult;
}

export class CsvBankLedgerVerifier implements LedgerVerifier {
  readonly name = "Uploaded Bank Statement CSV";
  constructor(private readonly bankLedger: Map<string, BankLedgerEntry>) {}

  verifyUtr(utr: string, claimedInr: number | null): LedgerCheckResult {
    const key = utr.trim().toUpperCase();
    if (this.bankLedger.size === 0) {
      return {
        status: "UNCONFIGURED",
        utr: key,
        reason: "No bank statement CSV uploaded in this session.",
      };
    }
    const entry = this.bankLedger.get(key);
    if (!entry) {
      return {
        status: "NOT_FOUND_IN_LEDGER",
        utr: key,
        reason: `UTR ${key} does not appear in any uploaded bank statement CSV (${this.bankLedger.size} ledger entries checked).`,
      };
    }
    if (claimedInr !== null && Math.abs(entry.amountInr - claimedInr) > 1) {
      return {
        status: "AMOUNT_MISMATCH",
        utr: key,
        claimedInr,
        ledgerEntry: entry,
      };
    }
    return { status: "MATCH", utr: key, ledgerEntry: entry };
  }
}

export class AuthorizedRailLedgerVerifier implements LedgerVerifier {
  readonly name = "I4C / NPCI Payment Rail Gateway";

  verifyUtr(utr: string): LedgerCheckResult {
    return {
      status: "UNCONFIGURED",
      utr: utr.trim().toUpperCase(),
      reason:
        "Requires authorized I4C 1930 / NPCI mTLS gateway credentials. SakshyaTrace does not mock live bank-rail responses.",
    };
  }
}
