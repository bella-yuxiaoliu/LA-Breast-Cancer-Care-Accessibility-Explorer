// src/utils/stats.ts

export interface LinearRegressionResult {
  a: number;
  b: number;
  r2: number;
}

/**
 * Ordinary least-squares fit y = a*x + b, plus R².
 * r2 is NaN when the fit is undefined (no points, vertical fit, or
 * all y values identical so total variance is zero).
 */
export function linearRegression(
  points: [number, number][],
): LinearRegressionResult {
  if (!points.length) {
    return { a: 0, b: 0, r2: NaN };
  }

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const [x, y] of points) {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const n = points.length;
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) {
    return { a: 0, b: sumY / n, r2: NaN };
  }
  const a = (n * sumXY - sumX * sumY) / denom;
  const b = (sumY - a * sumX) / n;

  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (const [x, y] of points) {
    const yHat = a * x + b;
    ssTot += (y - meanY) * (y - meanY);
    ssRes += (y - yHat) * (y - yHat);
  }
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : NaN;

  return { a, b, r2 };
}
