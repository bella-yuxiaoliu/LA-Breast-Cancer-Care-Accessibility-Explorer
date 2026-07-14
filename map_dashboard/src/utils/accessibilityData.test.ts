import { describe, it, expect } from 'vitest';
import { haversineKm, computeAccessibilityIndex } from './accessibilityData';

describe('haversineKm', () => {
  it('returns 0 for identical points', () => {
    expect(haversineKm(0, 0, 0, 0)).toBe(0);
  });

  it('matches the known ~111.2 km for one degree of longitude at the equator', () => {
    expect(haversineKm(0, 0, 1, 0)).toBeCloseTo(111.19, 1);
  });
});

describe('computeAccessibilityIndex', () => {
  it('matches a hand-computed weighted sum for a synthetic input row', () => {
    const ai = computeAccessibilityIndex({
      medicalAccess: 80,
      treatmentQuality: 70,
      livingSupport: 60,
      envQuality: 50,
      healthBurden: 40,
      socioeconStress: 30,
    });
    // 0.25*80 + 0.2*70 + 0.2*60 + 0.15*50 + 0.1*(100-40) + 0.1*(100-30) = 66.5
    expect(ai).toBeCloseTo(66.5, 10);
  });

  it('returns 100 when every sub-score is maximally favorable', () => {
    const ai = computeAccessibilityIndex({
      medicalAccess: 100,
      treatmentQuality: 100,
      livingSupport: 100,
      envQuality: 100,
      healthBurden: 0,
      socioeconStress: 0,
    });
    expect(ai).toBeCloseTo(100, 10);
  });
});
