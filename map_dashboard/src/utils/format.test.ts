import { describe, it, expect } from 'vitest';
import { formatMetric, formatPercent } from './format';

describe('formatMetric', () => {
  it('formats a normal number to the given decimal count', () => {
    expect(formatMetric(3.14159, 2)).toBe('3.14');
  });

  it('formats zero as a real value, not as missing', () => {
    expect(formatMetric(0)).toBe('0.0');
  });

  it('falls back to N/A for null/undefined/NaN', () => {
    expect(formatMetric(null)).toBe('N/A');
    expect(formatMetric(undefined)).toBe('N/A');
    expect(formatMetric(NaN)).toBe('N/A');
  });

  it('supports a custom fallback string', () => {
    expect(formatMetric(null, 1, 'NA')).toBe('NA');
  });
});

describe('formatPercent', () => {
  it('appends a % sign to a formatted number', () => {
    expect(formatPercent(50.5)).toBe('50.5%');
  });

  it('falls back to N/A without a % sign for missing values', () => {
    expect(formatPercent(undefined)).toBe('N/A');
  });
});
