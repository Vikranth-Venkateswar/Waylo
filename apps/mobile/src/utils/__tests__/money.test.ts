import { describe, expect, it } from 'vitest';
import { formatMoney, formatPercent, formatSignedMoney, groupIndian, parseRupees } from '../money';

describe('formatMoney', () => {
  it('formats paise with Indian digit grouping', () => {
    expect(formatMoney(123450)).toBe('₹1,234.50');
    expect(formatMoney(50000)).toBe('₹500');
    expect(formatMoney(12345678900)).toBe('₹12,34,56,789');
    expect(formatMoney(5)).toBe('₹0.05');
    expect(formatMoney(0)).toBe('₹0');
  });
  it('keeps decimals when asked', () => expect(formatMoney(50000, { alwaysDecimals: true })).toBe('₹500.00'));
  it('shows negatives and unknowns honestly', () => {
    expect(formatMoney(-7000)).toBe('-₹70');
    expect(formatMoney(undefined)).toBe('—');
    expect(formatMoney(null)).toBe('—');
  });
  it('accepts a bare currency code', () => {
    expect(formatMoney(2_050, 'INR')).toBe('₹20.50');
    expect(formatMoney(2_050, 'USD')).toBe('USD 20.50');
  });
  it('signed variant', () => {
    expect(formatSignedMoney(7000)).toBe('+₹70');
    expect(formatSignedMoney(-7000)).toBe('-₹70');
    expect(formatSignedMoney(0)).toBe('₹0');
  });
});

describe('groupIndian', () => {
  it('groups by 3 then 2', () => {
    expect(groupIndian('999')).toBe('999');
    expect(groupIndian('1000')).toBe('1,000');
    expect(groupIndian('100000')).toBe('1,00,000');
    expect(groupIndian('10000000')).toBe('1,00,00,000');
  });
});

describe('parseRupees', () => {
  it('parses what people type', () => {
    expect(parseRupees('500')).toBe(50000);
    expect(parseRupees('1,250.5')).toBe(125050);
    expect(parseRupees('₹ 99.99')).toBe(9999);
  });
  it('rejects anything that is not a positive amount', () => {
    for (const bad of ['', '0', '-5', 'abc', '1.234', '1e3', '.5']) expect(parseRupees(bad)).toBeNull();
  });
});

describe('formatPercent', () => {
  it('formats server percentages', () => {
    expect(formatPercent(20)).toBe('20%');
    expect(formatPercent(12.5)).toBe('12.5%');
  });
});
