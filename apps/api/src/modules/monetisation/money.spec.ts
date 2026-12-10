import { describe, expect, it } from 'vitest';
import { bpsOf, financialYearOf, includedTax, platformBpsFor, reversalFor, splitEarning } from './money.js';

const founding = { subscriptionPlatformBps: 2000, adsPlatformBps: 10000 };
const standard = { subscriptionPlatformBps: 3000, adsPlatformBps: 10000 };

describe('commission rates', () => {
  it('subscriptions use the programme rate', () => {
    expect(platformBpsFor(founding, 'SUBSCRIPTION')).toBe(2000);
    expect(platformBpsFor(standard, 'SUBSCRIPTION')).toBe(3000);
  });
  it('ad revenue stays with the platform', () => {
    expect(platformBpsFor(standard, 'ADS')).toBe(10000);
  });
});

describe('splitEarning', () => {
  it('₹100 subscription, founding creator → ₹80 creator, ₹20 platform', () => {
    const s = splitEarning({ grossMinor: 10_000, taxMinor: 0, feeMinor: 200, commissionBps: 2000 });
    expect(s.creatorMinor).toBe(8_000);
    expect(s.commissionMinor).toBe(2_000);
    expect(s.platformNetMinor).toBe(1_800);
  });
  it('₹100 subscription, regular creator → ₹70 creator, ₹30 platform', () => {
    expect(splitEarning({ grossMinor: 10_000, taxMinor: 0, feeMinor: 0, commissionBps: 3000 }).creatorMinor).toBe(7_000);
  });
  it('commission is calculated after tax and the parts always add up to the gross', () => {
    for (const gross of [1, 99, 101, 4_999, 12_345, 999_999]) {
      for (const bps of [0, 1000, 2000, 3000, 3333, 10_000]) {
        const tax = includedTax(gross, 1800);
        const s = splitEarning({ grossMinor: gross, taxMinor: tax, feeMinor: 0, commissionBps: bps });
        expect(s.creatorMinor + s.commissionMinor + s.taxMinor).toBe(gross);
        expect(s.commissionMinor).toBe(bpsOf(gross - tax, bps));
        expect(s.creatorMinor).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('rejects nonsense', () => {
    expect(() => splitEarning({ grossMinor: 0, taxMinor: 0, feeMinor: 0, commissionBps: 2000 })).toThrow();
    expect(() => splitEarning({ grossMinor: 100, taxMinor: 200, feeMinor: 0, commissionBps: 2000 })).toThrow();
    expect(() => bpsOf(100, 10_001)).toThrow();
  });
});

describe('includedTax', () => {
  it('18 % GST inside ₹118 is ₹18', () => expect(includedTax(11_800, 1800)).toBe(1_800));
  it('is zero when no tax rate is configured', () => expect(includedTax(11_800, 0)).toBe(0));
});

describe('reversalFor', () => {
  it('a full refund takes back the whole earning', () => {
    expect(reversalFor({ orderAmountMinor: 10_000, earningMinor: 7_000, alreadyReversedMinor: 0, refundedBeforeMinor: 0, refundMinor: 10_000 })).toBe(7_000);
  });
  it('partial refunds are proportional and the last one clears the remainder exactly', () => {
    const a = reversalFor({ orderAmountMinor: 9_999, earningMinor: 6_999, alreadyReversedMinor: 0, refundedBeforeMinor: 0, refundMinor: 3_333 });
    const b = reversalFor({ orderAmountMinor: 9_999, earningMinor: 6_999, alreadyReversedMinor: a, refundedBeforeMinor: 3_333, refundMinor: 3_333 });
    const c = reversalFor({ orderAmountMinor: 9_999, earningMinor: 6_999, alreadyReversedMinor: a + b, refundedBeforeMinor: 6_666, refundMinor: 3_333 });
    expect(a + b + c).toBe(6_999);
  });
  it('refuses to refund more than was paid', () => {
    expect(() => reversalFor({ orderAmountMinor: 100, earningMinor: 70, alreadyReversedMinor: 0, refundedBeforeMinor: 60, refundMinor: 50 })).toThrow();
  });
});

describe('financialYearOf', () => {
  it('runs April to March in Indian time', () => {
    expect(financialYearOf(new Date('2026-12-09T10:00:00Z'))).toBe('2026-27');
    expect(financialYearOf(new Date('2027-03-31T18:00:00Z'))).toBe('2026-27'); // 23:30 IST, 31 March
    expect(financialYearOf(new Date('2027-03-31T19:00:00Z'))).toBe('2027-28'); // 00:30 IST, 1 April
  });
});
