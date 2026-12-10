import { describe, expect, it } from 'vitest';
import { ACCOUNT_RE, GSTIN_RE, IFSC_RE, PAN_RE, blockerText, checkWithdrawal, hasBreakdown, ledgerTypeLabel, normaliseAccount, normaliseCode, payoutLabel } from '../creatorLogic';

describe('checkWithdrawal', () => {
  it('accepts an amount between the minimum and the available balance', () => {
    expect(checkWithdrawal(50_000, 50_000, 80_000)).toEqual({ ok: true });
    expect(checkWithdrawal(80_000, 50_000, 80_000)).toEqual({ ok: true });
  });
  it('rejects amounts below the minimum, above the balance, or not amounts at all', () => {
    expect(checkWithdrawal(49_999, 50_000, 80_000)).toEqual({ ok: false, reason: 'belowMinimum' });
    expect(checkWithdrawal(80_001, 50_000, 80_000)).toEqual({ ok: false, reason: 'aboveAvailable' });
    expect(checkWithdrawal(null, 50_000, 80_000)).toEqual({ ok: false, reason: 'invalid' });
    expect(checkWithdrawal(0, 50_000, 80_000)).toEqual({ ok: false, reason: 'invalid' });
    expect(checkWithdrawal(100.5, 50, 800)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('KYC format hints', () => {
  it('PAN', () => {
    expect(PAN_RE.test(normaliseCode(' aaapl1234c '))).toBe(true);
    expect(PAN_RE.test('AAAXL1234C')).toBe(false);
    expect(PAN_RE.test('AAAPL12345')).toBe(false);
  });
  it('IFSC', () => {
    expect(IFSC_RE.test('HDFC0001234')).toBe(true);
    expect(IFSC_RE.test('HDFC1001234')).toBe(false);
  });
  it('account number', () => {
    expect(ACCOUNT_RE.test(normaliseAccount('1234 5678 9012'))).toBe(true);
    expect(ACCOUNT_RE.test('12345678')).toBe(false);
    expect(ACCOUNT_RE.test('12345678901234567890')).toBe(false);
  });
  it('GSTIN', () => {
    expect(GSTIN_RE.test('29AAAPL1234C1Z5')).toBe(true);
    expect(GSTIN_RE.test('29AAAPL1234C1X5')).toBe(false);
  });
});

describe('wording', () => {
  it('explains each blocker', () => {
    expect(blockerText('belowMinimum', '₹500')).toContain('₹500');
    expect(blockerText('kycRequired', '₹500')).toMatch(/PAN/);
    expect(blockerText('somethingNew', '₹500')).toMatch(/not available/);
  });
  it('only "paid" reads as completed', () => {
    expect(payoutLabel('paid').tone).toBe('success');
    for (const s of ['requested', 'approved', 'processing']) expect(payoutLabel(s).tone).not.toBe('success');
    expect(payoutLabel('unknownStatus').label).toBe('unknownStatus');
  });
  it('labels ledger rows and falls back to the raw value', () => {
    expect(ledgerTypeLabel('payoutHold')).toBe('Withdrawal requested');
    expect(ledgerTypeLabel('newType')).toBe('newType');
    expect(hasBreakdown({ grossMinor: 10_000 } as never)).toBe(true);
    expect(hasBreakdown({} as never)).toBe(false);
  });
});
