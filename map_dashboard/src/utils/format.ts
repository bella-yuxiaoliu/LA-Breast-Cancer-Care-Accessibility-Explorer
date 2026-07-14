// src/utils/format.ts

/**
 * Format a numeric metric with a fixed decimal count, or a fallback string
 * when the value is null/undefined/NaN. Uses `!= null` (not `??`/`||`) so a
 * real value of 0 is formatted, not treated as missing.
 */
export function formatMetric(
  value: number | null | undefined,
  decimals = 1,
  fallback = 'N/A',
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  return value.toFixed(decimals);
}

export function formatPercent(
  value: number | null | undefined,
  decimals = 1,
  fallback = 'N/A',
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  return `${value.toFixed(decimals)}%`;
}
