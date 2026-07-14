// src/utils/accessibilityData.ts
import Papa from 'papaparse';
import proj4 from 'proj4';

export interface TractMetric {
  // Always present: every metricsMap entry is keyed and seeded with these.
  id: string;
  geoid: string;
  tract_id: string;
  // Present for tracts sourced from la_tract_metrics_final.csv; a tract that
  // only appears in the PLACES outcome file won't have these until/unless a
  // matching metrics row also exists.
  population?: number | string | null;
  county?: string;
  zip?: string | number | null;
  location?: string;
  lon?: number;
  lat?: number;
  ces_score?: number | null;
  pm25?: number | null;
  traffic?: number | null;
  pollution_score?: number | null;
  pop_char_score?: number | null;
  env_quality?: number | null;
  vulnerability?: number | null;
  ai_placeholder?: number | null;
  // Computed in loadAccessibilityData():
  min_facility_distance_km?: number;
  nearest_bcss?: number;
  medical_access?: number;
  treatment_quality?: number;
  living_count_within_10km?: number;
  living_mean_quality?: number | null;
  living_support?: number;
  accessibility_index?: number;
  env_exposure_index?: number | null;
  env_effect_index?: number | null;
  env_burden_index?: number | null;
  health_burden_index?: number | null;
  socioecon_index?: number | null;
  // PLACES mammography outcome, joined by tract id:
  mammography_use_50_74?: number | null;
  mammography_use_lcl?: number | null;
  mammography_use_ucl?: number | null;
  places_year?: string | number | null;
  // Remaining columns vary by source file (geojson percentile fields, etc.)
  [key: string]: any;
}

export interface Facility {
  id: string;
  name: string;
  type: string;
  subtype?: string;
  address?: string;
  city?: string;
  zip?: string | number;
  county?: string;
  lon: number;
  lat: number;
  bcss_score?: number;
  cases_per_year?: number;
  research_intensity?: number;
  quality_score?: number;
  hc_bcss_component?: number;
  has_mammography?: boolean;
  is_health_center?: boolean;
  is_hospital?: boolean;
  source?: string;
}

export interface LivingResource {
  id: string;
  name: string;
  type: string;
  lon: number;
  lat: number;
  quality_score?: number;
  open_hours?: string;
  county?: string;
}

export interface Park {
  id: string | number;
  name: string;
  address: string;
  lon: number;
  lat: number;
}

export interface AccessibilityData {
  geojson: any;
  metricsMap: Record<string, TractMetric>;
  facilities: Facility[];
  livingResources: LivingResource[];
  parks: Park[];
}

let cachedData: AccessibilityData | null = null;

export function dataUrl(fileName: string): string {
  // Vite 会根据 vite.config.ts 把 BASE_URL 设为：
  // - 本地开发：'/'
  // - GitHub Pages：'/project-team04/'
  const base = import.meta.env.BASE_URL || '/';

  // 去掉结尾多余的斜杠，避免出现 //data
  const normalizedBase = base.endsWith('/')
    ? base.slice(0, -1)
    : base;

  return `${normalizedBase}/data/${fileName}`;
}

export function normalizeTractId(raw: any): string | null {
  if (raw === undefined || raw === null) return null;
  const num = Number(raw);
  if (Number.isFinite(num)) {
    return num.toFixed(0).padStart(11, '0');
  }
  const s = String(raw).trim();
  return s || null;
}

export function safeMean(values: any[]): number | null {
  const nums = values
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Composite Accessibility Index (0-100) from the six resolved sub-scores.
 * Weights: 25% medical access, 20% treatment quality, 20% living support,
 * 15% environmental quality, 10% inverted health burden, 10% inverted
 * socioeconomic stress.
 */
export function computeAccessibilityIndex(inputs: {
  medicalAccess: number;
  treatmentQuality: number;
  livingSupport: number;
  envQuality: number;
  healthBurden: number;
  socioeconStress: number;
}): number {
  const {
    medicalAccess,
    treatmentQuality,
    livingSupport,
    envQuality,
    healthBurden,
    socioeconStress,
  } = inputs;
  return (
    0.25 * medicalAccess +
    0.2 * treatmentQuality +
    0.2 * livingSupport +
    0.15 * envQuality +
    0.1 * (100 - healthBurden) +
    0.1 * (100 - socioeconStress)
  );
}

export function haversineKm(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.asin(Math.sqrt(a));
  return R * c;
}

function parseCsv(text: string): any[] {
  const parsed = Papa.parse(text, {
    header: true,
    dynamicTyping: true,
    skipEmptyLines: true,
  });
  return (parsed.data || []).filter((d) => d != null) as any[];
}

/**
 * Load:
 * - la_tracts.geojson
 * - la_tract_metrics_final.csv
 * - la_facilities.csv
 * - la_living_resources.csv
 *
 * And compute:
 * - env_exposure_index / env_effect_index / env_burden_index / env_quality (0–100)
 * - health_burden_index / socioecon_index / vulnerability (0–100)
 * - medical_access / treatment_quality / living_support (0–100)
 * - accessibility_index (AI, 0–100)
 */
export async function loadAccessibilityData(): Promise<AccessibilityData> {
  if (cachedData) return cachedData;

  async function fetchText(url: string) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Failed to fetch ${url}`);
    return resp.text();
  }

  async function fetchTextWithFallback(primary: string, fallback?: string) {
    try {
      return await fetchText(primary);
    } catch (err) {
      if (fallback) {
        return await fetchText(fallback);
      }
      throw err;
    }
  }

  const [
    tractResp,
    metricsResp,
    outcomeResp,
    parksResp,
  ] = await Promise.all([
    fetch(dataUrl('la_tracts.geojson')),
    fetch(dataUrl('la_tract_metrics_final.csv')),
    fetch(dataUrl('la_tract_outcomes.csv')),
    fetch(dataUrl('la_parks_real.csv')),
  ]);

  const [geojson, metricsText, outcomeText, parksText, facText, livingText] =
    await Promise.all([
      tractResp.json(),
      metricsResp.text(),
      outcomeResp.text(),
      parksResp.text(),
      // Facilities: 先尝试 *_real，再退回 canonical
      fetchTextWithFallback(
        dataUrl('la_facilities_real.csv'),
        dataUrl('la_facilities.csv'),
      ),
      // Living resources
      fetchText(dataUrl('la_living_resources.csv')),
    ]);


  const metricsRows = parseCsv(metricsText);
  const facRows = facText ? parseCsv(facText) : [];
  const livingRows = parseCsv(livingText);
  const outcomeRows = parseCsv(outcomeText);
  const parksRows = parseCsv(parksText);

  // ---- Medical facilities ----
  const facilities: Facility[] = facRows
    .map((r: any, idx: number) => ({
      id: r.id ?? `fac-${idx}`,
      name: r.name ?? 'Unknown facility',
      type: r.type ?? 'hospital',
      lon: Number(r.lon ?? r.longitude ?? r.Lon ?? NaN),
      lat: Number(r.lat ?? r.latitude ?? r.Lat ?? NaN),
      bcss_score:
        r.bcss_score !== undefined ? Number(r.bcss_score) : undefined,
      cases_per_year:
        r.cases_per_year !== undefined
          ? Number(r.cases_per_year)
          : undefined,
      research_intensity:
        r.research_intensity !== undefined
          ? Number(r.research_intensity)
          : undefined,
    }))
    .filter((f) => Number.isFinite(f.lon) && Number.isFinite(f.lat));

  // ---- Living resources ----
  const livingResources: LivingResource[] = livingRows
    .map((r: any, idx: number) => ({
      id: r.id ?? `res-${idx}`,
      name: r.name ?? 'Unknown place',
      type: r.type ?? 'resource',
      lon: Number(r.lon ?? r.longitude ?? r.Lon ?? NaN),
      lat: Number(r.lat ?? r.latitude ?? r.Lat ?? NaN),
      quality_score:
        r.quality_score !== undefined ? Number(r.quality_score) : undefined,
      open_hours: r.open_hours,
      county: r.county,
    }))
    .filter((p) => Number.isFinite(p.lon) && Number.isFinite(p.lat));

  // ---- Base tract metrics (from la_tract_metrics_final.csv) ----
  const metricsMap: Record<string, TractMetric> = {};
  metricsRows.forEach((row: any, idx: number) => {
    const id =
      normalizeTractId(row.geoid) ??
      normalizeTractId(row.Tract) ??
      normalizeTractId(row.tract_id) ??
      normalizeTractId(idx);
    if (!id) return;

    const m: TractMetric = {
      id,
      geoid: id,
      tract_id: id,
      population: row.population ?? row.Population ?? null,
      county: row.county ?? row.County ?? 'Los Angeles',
      zip: row.zip ?? row.ZIP ?? null,
      location: row.location ?? row.ApproxLoc ?? '',
      lon: Number(row.lon ?? row.Longitude ?? NaN),
      lat: Number(row.lat ?? row.Latitude ?? NaN),
      ces_score: row.ces_score ?? row.CIscore ?? null,
      pm25: row.pm25 ?? row.PM2_5 ?? null,
      traffic: row.traffic ?? row.Traffic ?? null,
      pollution_score: row.pollution_score ?? row.PollutionScore ?? null,
      pop_char_score: row.pop_char_score ?? row.PopCharScore ?? null,
      env_quality: row.env_quality ?? null, // already 0–100
      vulnerability: row.vulnerability ?? row.PopCharP ?? null, // 0–100
      ai_placeholder: row.ai_placeholder ?? null,
    };
    metricsMap[id] = m;
  });

// ---- Observed outcome: PLACES mammography use ----
const outcomeById: Record<string, any> = {};
outcomeRows.forEach((row: any) => {
  const id =
    normalizeTractId(row.geoid) ??
    normalizeTractId(row.tract_fips) ??
    null;
  if (!id) return;

  outcomeById[id] = {
    mammography_use_50_74:
      row.mammography_use_50_74 != null
        ? Number(row.mammography_use_50_74)
        : null,
    mammography_use_lcl:
      row.mammography_use_lcl != null
        ? Number(row.mammography_use_lcl)
        : null,
    mammography_use_ucl:
      row.mammography_use_ucl != null
        ? Number(row.mammography_use_ucl)
        : null,
    places_year: row.places_year ?? null,
  };
});

Object.entries(outcomeById).forEach(([id, outcome]) => {
  if (!metricsMap[id]) {
    metricsMap[id] = {
      id,
      geoid: id,
      tract_id: id,
    };
  }
  Object.assign(metricsMap[id], outcome);
});

// ---- Add env / health / socio from geojson percentiles ----
  const features: any[] = geojson.features || [];
  features.forEach((feature) => {
    const p = feature.properties || {};
    const id =
      normalizeTractId(p.tract_id) ?? normalizeTractId(p.Tract) ?? null;
    if (id) {
      p.tract_id = id;
    }

    const metric: Partial<TractMetric> = (id && metricsMap[id]) ? metricsMap[id] : {};

    const exposureIndex = safeMean([
      p.Ozone_Pctl,
      p.PM2_5_Pctl,
      p.Diesel_PM_Pctl,
      p.DrinkingWaterPctl,
      p.Lead_Pctl,
      p.Pesticides_Pctl,
      p.Tox_Releases_Pctl,
      p.Traffic_Pctl,
    ]);

    const envEffectIndex = safeMean([
      p.Cleanups_Pctl,
      p.GW_Threats_Pctl,
      p.Haz_Waste_Pctl,
      p.ImpWaterBodPctl,
      p.Solid_Waste_Pctl,
    ]);

    const envBurdenIndex = safeMean([exposureIndex, envEffectIndex]);
    const envQualityFromPctl =
      envBurdenIndex != null ? 100 - envBurdenIndex : null;

    const envQuality =
      typeof metric.env_quality === 'number'
        ? metric.env_quality
        : envQualityFromPctl;

    const healthBurdenIndex = safeMean([
      p.Asthma_Pctl,
      p.LowBirthW_Pctl,
      p.Cardiovasc_Pctl,
    ]);

    const socioeconIndex = safeMean([
      p.Education_Pctl,
      p.Ling_Isol_Pctl,
      p.Poverty_Pctl,
      p.Unemploy_Pctl,
      p.HousBurd_Pctl,
    ]);

    const vulnerability =
      metric.vulnerability != null
        ? Number(metric.vulnerability)
        : p.PopCharP != null
        ? Number(p.PopCharP)
        : null;

    const mergedProps = {
      ...p,
      env_exposure_index: exposureIndex,
      env_effect_index: envEffectIndex,
      env_burden_index: envBurdenIndex,
      env_quality: envQuality,
      health_burden_index: healthBurdenIndex,
      socioecon_index: socioeconIndex,
      vulnerability,
    };

    feature.properties = { ...mergedProps, ...metric };

    if (id && metricsMap[id]) {
      Object.assign(metricsMap[id], mergedProps);
    }
  });

  // ---- Compute medical / living indices + AI based on facilities/resources ----
  const metricsArray = Object.values(metricsMap);

  // Medical: nearest distance + nearest hospital BCSS
  const distList: number[] = [];
  metricsArray.forEach((m) => {
    const lon = Number(m.lon);
    const lat = Number(m.lat);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      !facilities.length
    )
      return;
    const dists = facilities.map((f) =>
      haversineKm(lon, lat, Number(f.lon), Number(f.lat)),
    );
    const minDist = Math.min(...dists);
    distList.push(minDist);
    (m as any).min_facility_distance_km = minDist;
    const nearestIdx = dists.indexOf(minDist);
    const nearest = facilities[nearestIdx];
    if (nearest && nearest.bcss_score != null) {
      (m as any).nearest_bcss = Number(nearest.bcss_score);
    }
  });

  const distMin = distList.length ? Math.min(...distList) : 0;
  const distMax = distList.length ? Math.max(...distList) : 1;

  metricsArray.forEach((m: any) => {
    const d = m.min_facility_distance_km;
    let med = 50;
    if (typeof d === 'number' && distMax > distMin) {
      const t = (d - distMin) / (distMax - distMin); // 0 = close, 1 = far
      med = 100 * (1 - Math.max(0, Math.min(1, t)));
    }
    const treat =
      typeof m.nearest_bcss === 'number' ? Number(m.nearest_bcss) : med;
    m.medical_access = med;
    m.treatment_quality = treat;
  });

  // Living resources: count and quality within 10km
  const livingCountList: number[] = [];
  metricsArray.forEach((m: any) => {
    const lon = Number(m.lon);
    const lat = Number(m.lat);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      !livingResources.length
    )
      return;
    const distances = livingResources.map((p) =>
      haversineKm(lon, lat, Number(p.lon), Number(p.lat)),
    );
    const within10 = livingResources.filter(
      (_: any, idx: number) => distances[idx] <= 10,
    );
    const count = within10.length;
    livingCountList.push(count);
    const meanQuality = safeMean(
      within10.map((p: any) => p.quality_score),
    );
    m.living_count_within_10km = count;
    m.living_mean_quality = meanQuality;
  });

  const cMin = livingCountList.length ? Math.min(...livingCountList) : 0;
  const cMax = livingCountList.length ? Math.max(...livingCountList) : 1;

  metricsArray.forEach((m: any) => {
    const count = m.living_count_within_10km;
    const q = m.living_mean_quality;
    let living = 50;
    if (typeof count === 'number' && cMax > cMin) {
      const t = (count - cMin) / (cMax - cMin);
      const countScore = 100 * Math.max(0, Math.min(1, t));
      const qualityScore =
        typeof q === 'number' && !Number.isNaN(q) ? q : 50;
      living = 0.6 * countScore + 0.4 * qualityScore;
    } else if (typeof q === 'number' && !Number.isNaN(q)) {
      living = q;
    }
    m.living_support = living;
  });

  // Overall AI index
  metricsArray.forEach((m: any) => {
    const envQ =
      typeof m.env_quality === 'number' && !Number.isNaN(m.env_quality)
        ? m.env_quality
        : 50;
    const health =
      typeof m.health_burden_index === 'number' &&
      !Number.isNaN(m.health_burden_index)
        ? m.health_burden_index
        : 50;
    const socio =
      typeof m.socioecon_index === 'number' &&
      !Number.isNaN(m.socioecon_index)
        ? m.socioecon_index
        : 50;
    const med =
      typeof m.medical_access === 'number' &&
      !Number.isNaN(m.medical_access)
        ? m.medical_access
        : 50;
    const treat =
      typeof m.treatment_quality === 'number' &&
      !Number.isNaN(m.treatment_quality)
        ? m.treatment_quality
        : med;
    const living =
      typeof m.living_support === 'number' &&
      !Number.isNaN(m.living_support)
        ? m.living_support
        : 50;

    const ai = computeAccessibilityIndex({
      medicalAccess: med,
      treatmentQuality: treat,
      livingSupport: living,
      envQuality: envQ,
      healthBurden: health,
      socioeconStress: socio,
    });
    m.accessibility_index = ai;
  });

  // Write back to geojson properties
  features.forEach((feature) => {
    const id = feature.properties?.tract_id;
    if (id && metricsMap[id]) {
      feature.properties.accessibility_index =
        (metricsMap[id] as any).accessibility_index;
    }
  });

  // ---- Parks (centroid of polygons, State Plane CA Zone V -> WGS84) ----
  // Point coordinates in la_parks_real.csv are in US survey feet, but proj4
  // requires the false easting/northing (x_0/y_0) in the proj string to be
  // expressed in meters regardless of the +units the input points use.
  // 2,000,000 / 500,000 meters validated against a known address (3400 W
  // Wilshire Blvd, LA 90010 -> ~34.0616, -118.2980).
  const statePlaneEPSG2229 =
    '+proj=lcc +lat_1=34.03333333333333 +lat_2=35.46666666666667 +lat_0=33.5 +lon_0=-118 +x_0=2000000 +y_0=500000 +datum=NAD83 +units=us-ft +no_defs';
  const statePlaneToWGS84 = proj4(statePlaneEPSG2229, proj4.WGS84);

  const parks: Park[] = parksRows
    .map((r: any, idx: number) => {
      const wkt = String(r.the_geom || r.geom || '');
      const matches = wkt.match(/-?\d+\.?\d*/g) || [];
      if (matches.length < 2) return null;
      const nums = matches.map((n) => Number(n)).filter(Number.isFinite);
      if (nums.length < 2) return null;

      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (let i = 0; i < nums.length; i += 2) {
        const x = nums[i];
        const y = nums[i + 1];
        if (Number.isFinite(x) && Number.isFinite(y)) {
          sumX += x;
          sumY += y;
          count += 1;
        }
      }
      if (!count) return null;
      const centroidX = sumX / count;
      const centroidY = sumY / count;

      const [lon, lat] = statePlaneToWGS84.forward([centroidX, centroidY]);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < 32 ||
        lat > 36 ||
        lon < -121 ||
        lon > -116
      ) {
        return null;
      }

      return {
        id: r.OBJECTID ?? r.id ?? `park-${idx}`,
        name: r.Name ?? 'Park',
        address: r.Address ?? '',
        lon,
        lat,
      };
    })
    .filter(Boolean) as Park[];

  cachedData = {
    geojson,
    metricsMap,
    facilities,
    livingResources,
    parks,
  };
  return cachedData;
}
