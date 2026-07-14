<script setup lang="ts">
import { ref, watch } from 'vue';
import { loadAccessibilityData, haversineKm } from '../utils/accessibilityData';
import { formatMetric } from '../utils/format';

const props = defineProps<{
  selectedTract: string | null;
}>();

const loading = ref(false);
const state = ref<{
  metricsMap: Record<string, any>;
  facilities: any[];
} | null>(null);

const nearestHospitals = ref<any[]>([]);
const nearestCenters = ref<any[]>([]);

async function ensureStateLoaded() {
  if (state.value) return;
  loading.value = true;
  const data = await loadAccessibilityData();
  state.value = {
    metricsMap: data.metricsMap,
    facilities: data.facilities ?? [],
  };
  loading.value = false;
}

async function recomputeNearest() {
  if (!props.selectedTract) {
    nearestHospitals.value = [];
    nearestCenters.value = [];
    return;
  }

  await ensureStateLoaded();
  if (!state.value) return;

  const { metricsMap, facilities } = state.value;
  const m = metricsMap[props.selectedTract];
  if (!m || !m.lon || !m.lat) {
    nearestHospitals.value = [];
    nearestCenters.value = [];
    return;
  }

  const lon0 = Number(m.lon);
  const lat0 = Number(m.lat);

  const withDistance = (f: any) => ({
    ...f,
    distance_km: haversineKm(lon0, lat0, f.lon, f.lat),
  });

  // Nearest hospitals
  nearestHospitals.value = facilities
    .filter(
      (f: any) =>
        (f.is_hospital || f.type === 'hospital') &&
        typeof f.lon === 'number' &&
        typeof f.lat === 'number',
    )
    .map(withDistance)
    .sort((a, b) => {
      const da = a.distance_km ?? 1e9;
      const db = b.distance_km ?? 1e9;
      if (Math.abs(da - db) < 5) {
        // If distance is similar, sort by BCSS descending
        return (b.bcss_score ?? 0) - (a.bcss_score ?? 0);
      }
      return da - db;
    })
    .slice(0, 5);

  // Nearest FQHC / community health centers
  nearestCenters.value = facilities
    .filter(
      (f: any) =>
        (f.is_health_center || f.type === 'health_center') &&
        typeof f.lon === 'number' &&
        typeof f.lat === 'number',
    )
    .map(withDistance)
    .sort((a, b) => {
      const da = a.distance_km ?? 1e9;
      const db = b.distance_km ?? 1e9;
      if (Math.abs(da - db) < 5) {
        return (b.bcss_score ?? 0) - (a.bcss_score ?? 0);
      }
      return da - db;
    })
    .slice(0, 5);
}

watch(
  () => props.selectedTract,
  () => {
    void recomputeNearest();
  },
  { immediate: true },
);
</script>

<template>
  <section>
    <h2>Patient resources around the selected tract</h2>
    <p class="panel-intro">
      Select a census tract on the map to list nearby breast cancer-related
      medical resources, including hospitals and community health centers with
      higher BCSS scores.
    </p>

    <div v-if="!selectedTract" class="placeholder">
      Please pick a tract on the Map tab first.
    </div>

    <div v-else class="lists">
      <div class="list">
        <h3>Hospitals (top 5 by distance &amp; BCSS)</h3>
        <div v-if="loading">Loading…</div>
        <ul v-else>
          <li v-for="h in nearestHospitals" :key="h.id" class="card">
            <div class="name">{{ h.name }}</div>
            <div class="meta">
              <span>{{ h.city }} {{ h.zip }}</span>
              <span v-if="h.distance_km != null">
                {{ h.distance_km.toFixed(1) }} km
              </span>
            </div>
            <div class="scores">
              <span>
                BCSS:
                {{ formatMetric(h.bcss_score) }}
              </span>
              <span>
                Quality:
                {{ formatMetric(h.quality_score) }}
              </span>
              <span v-if="h.has_mammography">Mammography available</span>
            </div>
          </li>
        </ul>
      </div>

      <div class="list">
        <h3>Community health centers / FQHC (top 5)</h3>
        <div v-if="loading">Loading…</div>
        <ul v-else>
          <li v-for="c in nearestCenters" :key="c.id" class="card">
            <div class="name">{{ c.name }}</div>
            <div class="meta">
              <span>{{ c.city }} {{ c.zip }}</span>
              <span v-if="c.distance_km != null">
                {{ c.distance_km.toFixed(1) }} km
              </span>
            </div>
            <div class="scores">
              <span>
                HC BCSS component:
                {{ formatMetric(c.hc_bcss_component) }}
              </span>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.placeholder {
  padding: 16px;
  font-size: 13px;
  color: #6b7280;
  background: #f9fafb;
  border-radius: 8px;
}
.lists {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
  margin-top: 8px;
}
.list h3 {
  font-size: 14px;
  margin-bottom: 6px;
}
.card {
  list-style: none;
  border-radius: 8px;
  border: 1px solid #e5e7eb;
  padding: 8px 10px;
  margin-bottom: 6px;
  background: #ffffff;
}
.name {
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 4px;
}
.meta {
  font-size: 11px;
  color: #6b7280;
  display: flex;
  justify-content: space-between;
}
.scores {
  margin-top: 4px;
  font-size: 11px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
