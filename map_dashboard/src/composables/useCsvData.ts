// src/composables/useCsvData.ts
import Papa from 'papaparse';

export function parseNumber(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Fetch a CSV file and map each parsed row through `mapRow`.
 * Resolves to [] on any fetch/parse failure instead of throwing, since
 * callers treat "no data" and "load error" the same way (an empty chart).
 */
export async function loadCsvRows<T>(
  url: string,
  mapRow: (row: any, index: number) => T,
): Promise<T[]> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const text = await resp.text();
    return new Promise((resolve) => {
      Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => {
          resolve((res.data as any[]).map(mapRow));
        },
      });
    });
  } catch {
    return [];
  }
}
