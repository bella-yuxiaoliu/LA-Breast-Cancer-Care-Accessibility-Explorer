<script setup lang="ts">
import {
  computed,
  onMounted,
  onBeforeUnmount,
  ref,
  watch,
} from 'vue';
import * as echarts from 'echarts';
import {
  loadAccessibilityData,
  haversineKm,
  normalizeTractId,
} from '../utils/accessibilityData';
import { formatMetric, formatPercent } from '../utils/format';

import AdvancedTractAnalytics from './AdvancedTractAnalytics.vue';


const props = defineProps<{
  selectedTract: string | null;
}>();

const metricsById = ref<Record<string, any>>({});
const tractPropsById = ref<Record<string, any>>({});
const facilities = ref<any[]>([]);
const livingResources = ref<any[]>([]);

const nearestFacilities = ref<any[]>([]);
const nearbyLiving = ref<any[]>([]);

const envChartEl = ref<HTMLDivElement | null>(null);
const socioChartEl = ref<HTMLDivElement | null>(null);
let envChart: echarts.ECharts | null = null;
let socioChart: echarts.ECharts | null = null;

const loading = ref(false);

const selectedMetric = computed<any | null>(() => {
  if (!props.selectedTract) return null;
  const id = props.selectedTract;
  return metricsById.value[id] ?? null;
});

const selectedProps = computed<any | null>(() => {
  if (!props.selectedTract) return null;
  const id = props.selectedTract;
  return tractPropsById.value[id] ?? null;
});

const summary = computed(() => {
  const m = selectedMetric.value;
  if (!m) return null;
  const env = m.env_quality ?? 50;
  const health = m.health_burden_index ?? 50;
  const socio = m.socioecon_index ?? 50;
  const ai = m.accessibility_index ?? null;

  const envLabel = env >= 70 ? 'High' : env >= 40 ? 'Medium' : 'Low';
  const healthLabel =
    health >= 70 ? 'High' : health >= 40 ? 'Medium' : 'Low';
  const socioLabel =
    socio >= 70 ? 'High' : socio >= 40 ? 'Medium' : 'Low';

  const mamm =
    typeof m.mammography_use_50_74 === 'number' &&
    !Number.isNaN(m.mammography_use_50_74)
      ? Number(m.mammography_use_50_74)
      : null;
  let mammLabel: string | null = null;
  if (mamm != null) {
    mammLabel = mamm >= 80 ? 'High' : mamm >= 60 ? 'Medium' : 'Low';
  }

  return {
    id: m.tract_id ?? m.geoid ?? m.id,
    location: m.location ?? 'Selected tract',
    zip: m.zip,
    population: m.population,
    env,
    envLabel,
    health,
    healthLabel,
    socio,
    socioLabel,
    ai,
    mammography: mamm,
    mammographyLabel: mammLabel,
    medical_access: m.medical_access ?? 50,
    living_support: m.living_support ?? 50,
  };
});

const interpretation = computed(() => {
  const s = summary.value;
  if (!s) return '';
  const parts: string[] = [];

  if (s.ai != null) {
    const level =
      s.ai >= 70 ? 'high' : s.ai >= 40 ? 'medium' : 'low';
    parts.push(
      `Overall Accessibility Index is ${s.ai.toFixed(
        1,
      )}, which is considered ${level} support`,
    );
  }

  if (typeof s.mammography === 'number') {
    const level =
      s.mammography >= 80
        ? 'high screening coverage'
        : s.mammography >= 60
        ? 'moderate screening coverage'
        : 'low screening coverage';
    parts.push(
      `Mammography use (women 50–74) is ${s.mammography.toFixed(
        1,
      )}%, indicating ${level}`,
    );
  }

  const med = s.medical_access;
  const medLevel =
    med >= 70 ? 'good medical access' : med >= 40
      ? 'moderate medical access'
      : 'limited medical access';
  parts.push(medLevel);

  const living = s.living_support;
  const livingLevel =
    living >= 70
      ? 'strong living support'
      : living >= 40
      ? 'some living support'
      : 'relatively weak living support';
  parts.push(livingLevel);

  parts.push(`environmental quality is ${s.envLabel.toLowerCase()}`);
  parts.push(`health burden is ${s.healthLabel.toLowerCase()}`);
  parts.push(`socioeconomic stress is ${s.socioLabel.toLowerCase()}`);

  return parts.join('; ') + '.';
});

function ensureCharts() {
  if (envChartEl.value && !envChart) {
    envChart = echarts.init(envChartEl.value);
  }
  if (socioChartEl.value && !socioChart) {
    socioChart = echarts.init(socioChartEl.value);
  }
}

function updateEnvChart() {
  ensureCharts();
  if (!envChart) return;
  const p = selectedProps.value;
  if (!p) {
    envChart.clear();
    return;
  }
  const labels = [
    'Ozone',
    'PM2.5',
    'Diesel PM',
    'Traffic',
    'Tox release',
    'Water',
    'Lead',
    'Pesticides',
  ];
  const values = [
    p.Ozone_Pctl,
    p.PM2_5_Pctl,
    p.Diesel_PM_Pctl,
    p.Traffic_Pctl,
    p.Tox_Releases_Pctl,
    p.DrinkingWaterPctl,
    p.Lead_Pctl,
    p.Pesticides_Pctl,
  ].map((v: any) => (v == null ? null : Number(v)));

  envChart.setOption(
    {
      title: {
        text: 'Environmental exposure (percentile)',
        left: 0,
        top: 0,
        textStyle: { fontSize: 11 },
      },
      grid: { left: 40, right: 8, top: 28, bottom: 24 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { fontSize: 10 },
      },
      yAxis: { type: 'value', max: 100 },
      series: [{ type: 'bar', data: values }],
      tooltip: {},
    },
    true,
  );
}

function updateSocioChart() {
  ensureCharts();
  if (!socioChart) return;
  const p = selectedProps.value;
  if (!p) {
    socioChart.clear();
    return;
  }
  const labels = [
    'Education',
    'Ling. isol.',
    'Poverty',
    'Unemployment',
    'Housing burden',
  ];
  const values = [
    p.Education_Pctl,
    p.Ling_Isol_Pctl,
    p.Poverty_Pctl,
    p.Unemploy_Pctl,
    p.HousBurd_Pctl,
  ].map((v: any) => (v == null ? null : Number(v)));

  socioChart.setOption(
    {
      title: {
        text: 'Socioeconomic stress (percentile)',
        left: 0,
        top: 0,
        textStyle: { fontSize: 11 },
      },
      grid: { left: 40, right: 8, top: 28, bottom: 24 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { fontSize: 10 },
      },
      yAxis: { type: 'value', max: 100 },
      series: [{ type: 'bar', data: values }],
      tooltip: {},
    },
    true,
  );
}

function updateNearby() {
  const m = selectedMetric.value;
  if (!m || m.lon == null || m.lat == null) {
    nearestFacilities.value = [];
    nearbyLiving.value = [];
    envChart?.clear();
    socioChart?.clear();
    return;
  }
  const lon = Number(m.lon);
  const lat = Number(m.lat);

  // Medical resources
  const facWithDist = facilities.value.map((f: any) => ({
    ...f,
    distance_km: haversineKm(lon, lat, Number(f.lon), Number(f.lat)),
  }));
  facWithDist.sort((a, b) => a.distance_km - b.distance_km);
  nearestFacilities.value = facWithDist.slice(0, 5);

  // Living resources
  const livingWithDist = livingResources.value.map((p: any) => ({
    ...p,
    distance_km: haversineKm(lon, lat, Number(p.lon), Number(p.lat)),
  }));
  livingWithDist.sort((a, b) => a.distance_km - b.distance_km);
  nearbyLiving.value = livingWithDist.slice(0, 6);

  updateEnvChart();
  updateSocioChart();
}

onMounted(async () => {
  loading.value = true;
  try {
    const data = await loadAccessibilityData();
    metricsById.value = data.metricsMap;

    const propsMap: Record<string, any> = {};
    (data.geojson.features || []).forEach((f: any) => {
      const id =
        normalizeTractId(f.properties.tract_id) ??
        normalizeTractId(f.properties.Tract);
      if (!id) return;
      propsMap[id] = f.properties;
    });
    tractPropsById.value = propsMap;
    facilities.value = data.facilities;
    livingResources.value = data.livingResources;
  } finally {
    loading.value = false;
  }

  updateNearby();
  window.addEventListener('resize', handleResize);
});

function handleResize() {
  envChart?.resize();
  socioChart?.resize();
}

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  envChart?.dispose();
  socioChart?.dispose();
  envChart = null;
  socioChart = null;
});

watch(
  () => props.selectedTract,
  () => {
    updateNearby();
  },
);
</script>

<template>
  <section class="detail-card">
    <header class="detail-header">
      <h2>Tract details</h2>
      <span v-if="loading" class="tag">Loading…</span>
    </header>

    <div v-if="!summary" class="placeholder">
      Select a census tract on the map to see environment, socioeconomic, and nearby resource details.
    </div>

    <template v-else>
      <!-- Summary Card -->
      <div class="card summary-card">
        <div class="summary-main">
          <div class="summary-title">
            <div class="summary-location">
              {{ summary.location }}
            </div>
            <div class="summary-sub">
              Tract {{ summary.id }} · ZIP {{ summary.zip || 'N/A' }}
            </div>
          </div>
          <div class="summary-ai">
            <div class="ai-label">Accessibility Index</div>
            <div class="ai-value">
              {{ formatMetric(summary.ai) }}
            </div>
          </div>
        </div>
        <div class="summary-badges">
          <span class="pill">
            Env: {{ summary.envLabel }} ({{ summary.env.toFixed(1) }})
          </span>
          <span class="pill">
            Health burden: {{ summary.healthLabel }}
            ({{ summary.health.toFixed(1) }})
          </span>
          <span class="pill">
            Socioeconomic: {{ summary.socioLabel }}
            ({{ summary.socio.toFixed(1) }})
          </span>
        </div>
        <div class="summary-meta">
          <span>Population: {{ summary.population ?? 'N/A' }}</span>
          <span>
            Mammography use 50–74:
            {{ formatPercent(summary.mammography) }}
          </span>
          <span>Medical access: {{ summary.medical_access.toFixed(1) }}</span>
          <span>Living support: {{ summary.living_support.toFixed(1) }}</span>
        </div>
      </div>

      <!-- Env & Socio mini charts -->
      <div class="card charts-card">
        <div class="chart-block">
          <div ref="envChartEl" class="mini-chart"></div>
        </div>
        <div class="chart-block">
          <div ref="socioChartEl" class="mini-chart"></div>
        </div>
      </div>

      <!-- Nearby medical -->
      <div class="card table-card">
        <div class="card-title-row">
          <h3>Nearby cancer care facilities</h3>
          <span class="small-note">
            Top {{ nearestFacilities.length }} by distance
          </span>
        </div>
        <table v-if="nearestFacilities.length" class="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>BCSS</th>
              <th>Cases / year</th>
              <th>Distance</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in nearestFacilities" :key="f.id">
              <td>{{ f.name }}</td>
              <td>{{ f.type }}</td>
              <td>
                {{ formatMetric(f.bcss_score) }}
              </td>
              <td>{{ f.cases_per_year ?? 'N/A' }}</td>
              <td>{{ f.distance_km.toFixed(1) }} km</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="small-note">No facilities found in the dataset.</p>
      </div>

      <!-- Nearby living -->
      <div class="card table-card">
        <div class="card-title-row">
          <h3>Nearby living resources</h3>
          <span class="small-note">
            Top {{ nearbyLiving.length }} by distance
          </span>
        </div>
        <table v-if="nearbyLiving.length" class="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Quality</th>
              <th>Distance</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in nearbyLiving" :key="p.id">
              <td>{{ p.name }}</td>
              <td>{{ p.type }}</td>
              <td>
                {{ formatMetric(p.quality_score) }}
              </td>
              <td>{{ p.distance_km.toFixed(1) }} km</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="small-note">No living resources found in the dataset.</p>
      </div>

      <!-- Interpretation -->
      <div class="card explanation-card">
        <h3>How to read this tract</h3>
        <p class="explanation-text">
          {{ interpretation }}
        </p>
      </div>
      <AdvancedTractAnalytics :selected-tract="props.selectedTract" />
    </template>
  </section>
</template>

<style scoped>
.detail-card {
  background: #ffffff;
  border-radius: 10px;
  padding: 10px 12px 12px;
  border: 1px solid #e5e7eb;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}

.detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.detail-header h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #e5e7eb;
}

.placeholder {
  font-size: 12px;
  color: #6b7280;
}

.card {
  border-radius: 8px;
  border: 1px solid #e5e7eb;
  padding: 8px 10px;
  font-size: 12px;
}

.summary-card {
  background: #f9fafb;
}

.summary-main {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.summary-location {
  font-weight: 600;
}

.summary-sub {
  font-size: 11px;
  color: #6b7280;
}

.ai-label {
  font-size: 11px;
  color: #6b7280;
}

.ai-value {
  font-size: 20px;
  font-weight: 600;
}

.summary-badges {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.pill {
  border-radius: 999px;
  padding: 2px 8px;
  background: #e5e7eb;
}

.summary-meta {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: #4b5563;
}

.charts-card {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.mini-chart {
  width: 100%;
  height: 140px;
}

.table-card .card-title-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.card-title-row h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 4px;
}

.data-table th,
.data-table td {
  padding: 3px 4px;
  border-bottom: 1px solid #e5e7eb;
  text-align: left;
}

.data-table th {
  font-weight: 600;
  font-size: 11px;
  color: #6b7280;
}

.data-table td {
  font-size: 12px;
}

.small-note {
  font-size: 11px;
  color: #6b7280;
}

.explanation-card h3 {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
}

.explanation-text {
  margin: 0;
  font-size: 12px;
  color: #4b5563;
}
</style>
