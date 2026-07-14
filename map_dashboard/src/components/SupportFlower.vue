<script setup lang="ts">
import {
  computed,
  onMounted,
  onBeforeUnmount,
  ref,
  watch,
} from 'vue';
import * as echarts from 'echarts';
import { loadAccessibilityData } from '../utils/accessibilityData';

const props = defineProps<{
  selectedTract: string | null;
}>();

const chartEl = ref<HTMLDivElement | null>(null);
let chart: echarts.ECharts | null = null;

const metricsById = ref<Record<string, any>>({});
const loading = ref(false);

const strengths = ref<{ key: string; name: string; value: number }[]>(
  [],
);
const weaknesses = ref<{ key: string; name: string; value: number }[]>(
  [],
);
const currentAI = ref<number | null>(null);
const currentLocation = ref<string>('');

const laAverage = computed(() => {
  const vals = Object.values(metricsById.value);
  if (!vals.length) return null;
  const sum = {
    med: 0,
    treat: 0,
    living: 0,
    env: 0,
    healthGood: 0,
    socioGood: 0,
  };
  let count = 0;
  for (const m of vals) {
    const med = Number(m.medical_access ?? 50);
    const treat = Number(m.treatment_quality ?? med);
    const living = Number(m.living_support ?? 50);
    const env = Number(m.env_quality ?? 50);
    const healthGood = 100 - Number(m.health_burden_index ?? 50);
    const socioGood = 100 - Number(m.socioecon_index ?? 50);
    sum.med += med;
    sum.treat += treat;
    sum.living += living;
    sum.env += env;
    sum.healthGood += healthGood;
    sum.socioGood += socioGood;
    count += 1;
  }
  if (!count) return null;
  return {
    med: sum.med / count,
    treat: sum.treat / count,
    living: sum.living / count,
    env: sum.env / count,
    healthGood: sum.healthGood / count,
    socioGood: sum.socioGood / count,
  };
});

function ensureChart() {
  if (!chartEl.value) return;
  if (!chart) {
    chart = echarts.init(chartEl.value);
  }
}

function renderEmpty() {
  ensureChart();
  if (!chart) return;
  chart.setOption(
    {
      title: {
        text: 'Select a tract on the map to view Support Flower',
        left: 'center',
        top: 'middle',
        textStyle: {
          fontSize: 13,
          fontWeight: 400,
          color: '#6b7280',
        },
      },
      radar: undefined,
      legend: undefined,
      series: [],
    },
    true,
  );
  strengths.value = [];
  weaknesses.value = [];
  currentAI.value = null;
  currentLocation.value = '';
}

function updateChart() {
  const id = props.selectedTract;
  if (!id || !metricsById.value[id]) {
    renderEmpty();
    return;
  }
  ensureChart();
  if (!chart) return;

  const m = metricsById.value[id];

  const med = Number(m.medical_access ?? 50);
  const treat = Number(m.treatment_quality ?? med);
  const living = Number(m.living_support ?? 50);
  const env = Number(m.env_quality ?? 50);
  const healthGood = 100 - Number(m.health_burden_index ?? 50);
  const socioGood = 100 - Number(m.socioecon_index ?? 50);
  const ai = m.accessibility_index ?? null;

  const avg = laAverage.value;

  const dims = [
    { key: 'med', name: 'Medical Access', value: med },
    { key: 'treat', name: 'Treatment Quality', value: treat },
    { key: 'living', name: 'Living Support', value: living },
    { key: 'env', name: 'Environment', value: env },
    { key: 'health', name: 'Health (better = outer)', value: healthGood },
    {
      key: 'socio',
      name: 'Socioeconomic (better = outer)',
      value: socioGood,
    },
  ];

  const sorted = [...dims].sort((a, b) => b.value - a.value);
  strengths.value = sorted.slice(0, 2);
  weaknesses.value = sorted.slice(-2).reverse();

  currentAI.value = typeof ai === 'number' ? ai : null;
  currentLocation.value = `${m.location ?? 'Selected tract'}${
    m.zip ? ` · ZIP ${m.zip}` : ''
  }`;

  const indicators = [
    { name: 'Medical Access', max: 100 },
    { name: 'Treatment Quality', max: 100 },
    { name: 'Living Support', max: 100 },
    { name: 'Environment', max: 100 },
    { name: 'Health (better = outer)', max: 100 },
    { name: 'Socioeconomic (better = outer)', max: 100 },
  ];

  const selectedValues = [
    med,
    treat,
    living,
    env,
    healthGood,
    socioGood,
  ];

  const avgValues =
    avg == null
      ? [50, 50, 50, 50, 50, 50]
      : [
          avg.med,
          avg.treat,
          avg.living,
          avg.env,
          avg.healthGood,
          avg.socioGood,
        ];

  chart.setOption(
    {
      title: { text: '' },
      tooltip: {},
      legend: {
        bottom: 0,
        data: ['Selected tract', 'LA average'],
      },
      radar: {
        indicator: indicators,
        radius: '65%',
        splitNumber: 4,
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: selectedValues,
              name: 'Selected tract',
              areaStyle: { opacity: 0.25 },
            },
            {
              value: avgValues,
              name: 'LA average',
              lineStyle: { type: 'dashed' },
              areaStyle: { opacity: 0.05 },
            },
          ],
        },
      ],
    },
    true,
  );
}

onMounted(async () => {
  loading.value = true;
  try {
    const data = await loadAccessibilityData();
    metricsById.value = data.metricsMap;
  } finally {
    loading.value = false;
  }
  updateChart();
  window.addEventListener('resize', handleResize);
});

function handleResize() {
  chart?.resize();
}

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  chart?.dispose();
  chart = null;
});

watch(
  () => props.selectedTract,
  () => {
    updateChart();
  },
);
</script>

<template>
  <section class="flower-card">
    <header class="flower-header">
      <h2>Support Flower</h2>
      <span v-if="loading" class="tag">Loading…</span>
    </header>
    <div ref="chartEl" class="flower-chart"></div>

    <div v-if="currentAI !== null" class="flower-meta">
      <div class="ai-line">
        <span class="ai-label">Accessibility Index</span>
        <span class="ai-value">{{ currentAI.toFixed(1) }}</span>
      </div>
      <div class="location-line">
        {{ currentLocation }}
      </div>

      <div class="strength-weakness">
        <div class="sw-block">
          <div class="sw-title">Strengths</div>
          <ul>
            <li v-for="s in strengths" :key="s.key">
              {{ s.name }} – <strong>{{ s.value.toFixed(1) }}</strong>
            </li>
          </ul>
        </div>
        <div class="sw-block">
          <div class="sw-title">Weak spots</div>
          <ul>
            <li v-for="w in weaknesses" :key="w.key">
              {{ w.name }} – <strong>{{ w.value.toFixed(1) }}</strong>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <p v-else class="flower-note">
      Select any census tract on the map to view its
      <strong>Medical Access / Treatment Quality / Living Support / Environment / Health burden / Socioeconomic</strong>
      strengths and weaknesses across six dimensions.
    </p>
  </section>
</template>

<style scoped>
.flower-card {
  background: #ffffff;
  border-radius: 10px;
  padding: 10px 12px 12px;
  border: 1px solid #e5e7eb;
}

.flower-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.flower-header h2 {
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

.flower-chart {
  width: 100%;
  height: 280px;
}

.flower-meta {
  margin-top: 8px;
  font-size: 12px;
}

.ai-line {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 2px;
}

.ai-label {
  color: #6b7280;
}

.ai-value {
  font-weight: 600;
  font-size: 16px;
}

.location-line {
  color: #6b7280;
  margin-bottom: 6px;
}

.strength-weakness {
  display: flex;
  gap: 12px;
}

.sw-block {
  flex: 1;
}

.sw-title {
  font-weight: 600;
  margin-bottom: 2px;
}

.sw-block ul {
  list-style: none;
  padding: 0;
  margin: 0;
}

.sw-block li {
  color: #4b5563;
}

.flower-note {
  font-size: 12px;
  color: #6b7280;
  margin-top: 6px;
}
</style>
