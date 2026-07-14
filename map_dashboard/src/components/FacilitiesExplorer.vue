<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import * as echarts from 'echarts';
import { dataUrl } from '../utils/accessibilityData';
import { formatMetric } from '../utils/format';
import { loadCsvRows, parseNumber } from '../composables/useCsvData';

interface Facility {
  id: string;
  name: string;
  type: string;
  subtype?: string;
  address?: string;
  city?: string;
  zip?: string;
  county?: string;
  lon?: number | null;
  lat?: number | null;
  quality_score?: number | null;
  hc_bcss_component?: number | null;
  has_mammography?: boolean;
  is_health_center?: boolean;
  is_hospital?: boolean;
  bcss_score?: number | null;
  source?: string;
}

const chartEl = ref<HTMLDivElement | null>(null);
let chart: echarts.ECharts | null = null;

const facilities = ref<Facility[]>([]);
const activeType = ref<'all' | 'hospital' | 'health_center'>('all');
const loading = ref(false);

async function loadFacilities() {
  loading.value = true;
  const rows = await loadCsvRows<Facility>(
    dataUrl('la_facilities_real.csv'),
    (r, idx) => {
      const hasMam =
        r.has_mammography === '1' ||
        r.has_mammography === 1 ||
        r.has_mammography === true ||
        String(r.has_mammography).toLowerCase() === 'true';
      const isHC =
        r.is_health_center === '1' ||
        r.is_health_center === 1 ||
        String(r.is_health_center).toLowerCase() === 'true';
      const isHosp =
        r.is_hospital === '1' ||
        r.is_hospital === 1 ||
        String(r.is_hospital).toLowerCase() === 'true';

      return {
        id: r.id ?? `fac-${idx}`,
        name: r.name ?? 'Unknown facility',
        type: r.type ?? 'other',
        subtype: r.subtype,
        address: r.address,
        city: r.city,
        zip: r.zip,
        county: r.county,
        lon: parseNumber(r.lon ?? r.longitude),
        lat: parseNumber(r.lat ?? r.latitude),
        quality_score: parseNumber(r.quality_score),
        hc_bcss_component: parseNumber(r.hc_bcss_component),
        has_mammography: hasMam,
        is_health_center: isHC,
        is_hospital: isHosp,
        bcss_score: parseNumber(r.bcss_score),
        source: r.source,
      };
    },
  );
  loading.value = false;
  return rows;
}

const filteredFacilities = computed(() => {
  if (activeType.value === 'all') return facilities.value;
  if (activeType.value === 'hospital') {
    return facilities.value.filter(
      (f) => f.is_hospital || f.type === 'hospital',
    );
  }
  if (activeType.value === 'health_center') {
    return facilities.value.filter(
      (f) => f.is_health_center || f.type === 'health_center',
    );
  }
  return facilities.value;
});

const summary = computed(() => {
  const rows = facilities.value;
  if (!rows.length) return null;
  const total = rows.length;
  const hospitals = rows.filter(
    (f) => f.is_hospital || f.type === 'hospital',
  ).length;
  const centers = rows.filter(
    (f) => f.is_health_center || f.type === 'health_center',
  ).length;
  const mammSites = rows.filter((f) => f.has_mammography).length;

  const bcssVals = rows
    .map((f) => f.bcss_score)
    .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
  const avgBCSS = bcssVals.length
    ? bcssVals.reduce((s, x) => s + x, 0) / bcssVals.length
    : null;

  return { total, hospitals, centers, mammSites, avgBCSS };
});

async function initChart() {
  const rows = filteredFacilities.value;
  if (!chartEl.value) return;
  if (!chart) chart = echarts.init(chartEl.value);

  if (!rows.length) {
    chart.setOption({
      title: {
        text: 'No facility data loaded',
        left: 'center',
        top: 'middle',
      },
    });
    return;
  }

  const points = rows
    .filter(
      (f) =>
        typeof f.quality_score === 'number' &&
        typeof f.bcss_score === 'number',
    )
    .map((f) => [f.quality_score!, f.bcss_score!, f]);

  chart.setOption({
    title: {
      text: 'Facility quality vs BCSS score',
      subtext: 'One point = one facility (hospital / FQHC / etc.)',
      left: 'center',
      top: 4,
      textStyle: { fontSize: 13 },
      subtextStyle: { fontSize: 11 },
    },
    grid: { left: 48, right: 16, top: 48, bottom: 40 },
    tooltip: {
      trigger: 'item',
      formatter: (p: any) => {
        const f: Facility = p.data[2];
        const lines = [
          `<strong>${f.name}</strong>`,
          `${f.type}${f.subtype ? ' · ' + f.subtype : ''}`,
          f.city ? `${f.city} ${f.zip ?? ''}` : '',
          `Quality score: ${formatMetric(f.quality_score)}`,
          `BCSS: ${formatMetric(f.bcss_score)}`,
          f.has_mammography ? 'Mammography available' : '',
          f.is_health_center ? 'Health center / FQHC' : '',
        ].filter(Boolean);
        return lines.join('<br/>');

      },
    },
    xAxis: {
      type: 'value',
      name: 'CMS quality score (0–100)',
      nameLocation: 'middle',
      nameGap: 28,
    },
    yAxis: {
      type: 'value',
      name: 'BCSS score (0–100)',
      nameLocation: 'middle',
      nameGap: 48,
    },
    series: [
      {
        type: 'scatter',
        data: points,
        symbolSize: 7,
      },
    ],
  });
}

function handleResize() {
  chart?.resize();
}

onMounted(async () => {
  facilities.value = await loadFacilities();
  await initChart();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  chart?.dispose();
});
</script>

<template>
  <section>
    <h2>Cancer care facilities and BCSS</h2>
    <p class="panel-intro">
      Real facility view built from <strong>CDPH + CMS + HRSA</strong>. Each
      point is a hospital or community health center; x-axis is CMS overall
      quality, y-axis is the composite BCSS score.
    </p>

    <div class="top-row">
      <div v-if="summary" class="summary">
        <div class="summary-item">
          <div class="label">Total facilities</div>
          <div class="value">{{ summary.total }}</div>
        </div>
        <div class="summary-item">
          <div class="label">Hospitals</div>
          <div class="value">{{ summary.hospitals }}</div>
        </div>
        <div class="summary-item">
          <div class="label">Health centers (FQHC)</div>
          <div class="value">{{ summary.centers }}</div>
        </div>
        <div class="summary-item">
          <div class="label">Mammography sites</div>
          <div class="value">{{ summary.mammSites }}</div>
        </div>
        <div class="summary-item">
          <div class="label">Mean BCSS</div>
          <div class="value">
            {{ formatMetric(summary.avgBCSS) }}
          </div>
        </div>
      </div>

      <div class="filters">
        <span>Filter:</span>
        <button
          :class="{ active: activeType === 'all' }"
          @click="activeType = 'all'; initChart();"
        >
          All
        </button>
        <button
          :class="{ active: activeType === 'hospital' }"
          @click="activeType = 'hospital'; initChart();"
        >
          Hospitals
        </button>
        <button
          :class="{ active: activeType === 'health_center' }"
          @click="activeType = 'health_center'; initChart();"
        >
          Health centers
        </button>
      </div>
    </div>

    <div v-if="loading" class="loading-text">
      Loading facility data…
    </div>

    <div
      v-else
      ref="chartEl"
      style="width: 100%; height: 420px; border: 1px solid #e5e7eb; border-radius: 8px; background: #fff;"
    ></div>
  </section>
</template>

<style scoped>
.top-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 8px;
}
.summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.summary-item .label {
  font-size: 11px;
  color: #6b7280;
}
.summary-item .value {
  font-size: 16px;
  font-weight: 600;
}
.filters {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.filters button {
  padding: 4px 8px;
  border-radius: 999px;
  border: 1px solid #d1d5db;
  background: #f9fafb;
  cursor: pointer;
}
.filters button.active {
  background: #111827;
  color: #fff;
  border-color: #111827;
}
.loading-text {
  margin-top: 8px;
  font-size: 12px;
  color: #6b7280;
}
</style>
