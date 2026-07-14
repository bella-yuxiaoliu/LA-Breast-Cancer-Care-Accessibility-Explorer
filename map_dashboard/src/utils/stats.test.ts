import { describe, it, expect } from 'vitest';
import { linearRegression } from './stats';

describe('linearRegression', () => {
  it('fits a perfect line exactly', () => {
    const { a, b, r2 } = linearRegression([
      [1, 2],
      [2, 4],
      [3, 6],
    ]);
    expect(a).toBeCloseTo(2, 10);
    expect(b).toBeCloseTo(0, 10);
    expect(r2).toBeCloseTo(1, 10);
  });

  it('matches a hand-computed slope/intercept for noisy points', () => {
    // y = 1 + 1*x plus one outlier at (3, 2)
    const { a, b } = linearRegression([
      [1, 2],
      [2, 3],
      [3, 2],
    ]);
    expect(a).toBeCloseTo(0, 10);
    expect(b).toBeCloseTo(7 / 3, 10);
  });

  it('returns NaN r2 when all y values are identical', () => {
    const { r2 } = linearRegression([
      [1, 5],
      [2, 5],
      [3, 5],
    ]);
    expect(Number.isNaN(r2)).toBe(true);
  });

  it('returns a=0, r2=NaN for an empty input', () => {
    const { a, b, r2 } = linearRegression([]);
    expect(a).toBe(0);
    expect(b).toBe(0);
    expect(Number.isNaN(r2)).toBe(true);
  });
});
