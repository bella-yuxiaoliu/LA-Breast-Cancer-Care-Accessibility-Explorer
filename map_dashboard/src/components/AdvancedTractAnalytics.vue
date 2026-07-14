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
import { linearRegression } from '../utils/stats';

const props = defineProps<{
  selectedTract: string | null;
}>();

const loading = ref(false);
const metricsById = ref<Record<string, any>>({});

const parallelEl = ref<HTMLDivElement | null>(null);
const scatterEl = ref<HTMLDivElement | null>(null);

let parallelChart: echarts.ECharts | null = null;
let scatterChart: echarts.ECharts | null = null;

function ensureCharts() {
  if (parallelEl.value && !parallelChart) {
    parallelChart = echarts.init(parallelEl.value);
  }
  if (scatterEl.value && !scatterChart) {
    scatterChart = echarts.init(scatterEl.value);
  }
}

const hasMetrics = computed(() => {
  return Object.keys(metricsById.value).length > 0;
});

const selectedMetric = computed<any | null>(() => {
  if (!props.selectedTract) return null;
  return metricsById.value[props.selectedTract] ?? null;
});

async function ensureDataLoaded() {
  if (hasMetrics.value || loading.value) return;
  loading.value = true;
  try {
    const data = await loadAccessibilityData();
    metricsById.value = data.metricsMap ?? {};
  } finally {
    loading.value = false;
  }
}

function updateParallelChart() {
  if (!parallelChart) return;
  if (!hasMetrics.value || !selectedMetric.value) {
    parallelChart.clear();
    return;
  }

  const dims = [
    { key: 'pollution_score', name: 'Pollution' },
    { key: 'pop_char_score', name: 'Population characteristics' },
    { key: 'env_quality', name: 'Environment quality' },
    { key: 'vulnerability', name: 'Vulnerability' },
    {
      key: 'accessibility_index',
      altKey: 'ai_placeholder',
      name: 'Accessibility index',
    },
  ] as const;

  const allData: number[][] = [];
  const selectedData: number[][] = [];

  const entries = Object.entries(metricsById.value);
  const selectedId = props.selectedTract;

  for (const [id, m] of entries) {
    const row: number[] = [];
    let hasMissing = false;

    for (const dim of dims) {
      let raw: any = (m as any)[dim.key];
      if ((raw == null || raw === '') && (dim as any).altKey) {
        raw = (m as any)[(dim as any).altKey];
      }
      const v =
        raw == null || raw === ''
          ? null
          : Number(raw);
      if (!Number.isFinite(v as number)) {
        hasMissing = true;
        break;
      }
      row.push(v as number);
    }

    if (hasMissing) continue;
    allData.push(row);
    if (selectedId && id === selectedId) {
      selectedData.push(row);
    }
  }

  if (!allData.length) {
    parallelChart.setOption({
      title: {
        text: 'No tract-level metrics available',
        left: 'center',
        top: 'middle',
      },
    });
    return;
  }

  const axisDefs = dims.map((d, idx) => ({
    dim: idx,
    name: d.name,
    min: 0,
    max: 100,
  }));

  parallelChart.setOption(
    {
      tooltip: {
        trigger: 'item',
      },
      parallelAxis: axisDefs,
      parallel: {
        left: '5%',
        right: '5%',
        bottom: 40,
        top: 40,
        parallelAxisDefault: {
          type: 'value',
          min: 0,
          max: 100,
          nameLocation: 'end',
          nameTextStyle: {
            fontSize: 10,
          },
          axisLabel: {
            fontSize: 9,
          },
        },
      },
      legend: {
        bottom: 0,
        data: ['All tracts', 'Selected tract'],
      },
      series: [
        {
          name: 'All tracts',
          type: 'parallel',
          smooth: true,
          lineStyle: {
            width: 0.6,
            opacity: 0.18,
          },
          data: allData,
        },
        {
          name: 'Selected tract',
          type: 'parallel',
          smooth: true,
          lineStyle: {
            width: 3,
          },
          data: selectedData,
          zlevel: 2,
        },
      ],
    },
    true,
  );
}

function updateScatterChart() {
  if (!scatterChart) return;
  if (!hasMetrics.value) {
    scatterChart.clear();
    return;
  }

  const points: {
    id: string;
    ai: number;
    mamm: number;
    env: number | null;
    label: string;
  }[] = [];

  const entries = Object.entries(metricsById.value);
  for (const [id, m] of entries) {
    const aiRaw =
      (m as any).accessibility_index ??
      (m as any).ai_placeholder;
    const mammRaw = (m as any).mammography_use_50_74;
    if (aiRaw == null || mammRaw == null) continue;
    const ai = Number(aiRaw);
    const mamm = Number(mammRaw);
    if (!Number.isFinite(ai) || !Number.isFinite(mamm)) continue;
    const env =
      (m as any).env_quality != null
        ? Number((m as any).env_quality)
        : null;
    const label =
      (m as any).location ??
      `Tract ${id}`;
    points.push({
      id,
      ai,
      mamm,
      env: Number.isFinite(env as number) ? (env as number) : null,
      label,
    });
  }

  if (!points.length) {
    scatterChart.setOption({
      title: {
        text: 'No AI / mammography data available',
        left: 'center',
        top: 'middle',
      },
    });
    return;
  }

  const scatterData = points.map((p) => [
    p.ai,
    p.mamm,
    p.env ?? 0,
    p.id,
    p.label,
  ]);

  const lrPoints: [number, number][] = points.map((p) => [
    p.ai,
    p.mamm,
  ]);
  const { a, b, r2 } = linearRegression(lrPoints);

  const xs = lrPoints.map(([x]) => x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const lineData = [
    [minX, a * minX + b],
    [maxX, a * maxX + b],
  ];

  const selectedId = props.selectedTract;
  const selectedPointArray = scatterData.filter(
    (row) => row[3] === selectedId,
  );

  scatterChart.setOption(
    {
      title: {
        text: 'Accessibility index vs. mammography use',
        left: 'center',
        top: 8,
        textStyle: {
          fontSize: 12,
          fontWeight: 600,
        },
        subtext:
          r2 > 0
            ? `Linear trend: slope ${a.toFixed(
                2,
              )}, R² ${r2.toFixed(2)}`
            : '',
        subtextStyle: {
          fontSize: 11,
        },
      },
      grid: {
        left: 48,
        right: 16,
        top: 60,
        bottom: 40,
      },
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          const v = params.value as any[];
          return [
            `<strong>${v[4]}</strong>`,
            `AI: ${v[0].toFixed(1)}`,
            `Mammography use: ${v[1].toFixed(1)}%`,
            v[2] != null
              ? `Env. quality: ${v[2].toFixed(1)}`
              : '',
          ]
            .filter(Boolean)
            .join('<br/>');
        },
      },
      xAxis: {
        type: 'value',
        name: 'Accessibility index',
        min: 0,
        max: 100,
        nameLocation: 'middle',
        nameGap: 25,
      },
      yAxis: {
        type: 'value',
        name: 'Mammography use 50–74 (%)',
        min: 0,
        max: 100,
        nameLocation: 'middle',
        nameGap: 30,
      },
      visualMap: {
        type: 'continuous',
        dimension: 2,
        min: 0,
        max: 100,
        text: ['Env. high', 'Env. low'],
        realtime: false,
        calculable: true,
        right: 10,
        bottom: 10,
        inRange: {
          color: ['#e5e7eb', '#1d4ed8'],
        },
      },
      brush: {
        toolbox: ['rect', 'clear'],
        xAxisIndex: 'all',
        yAxisIndex: 'all',
      },
      series: [
        {
          name: 'All tracts',
          type: 'scatter',
          symbolSize: 4,
          itemStyle: {
            opacity: 0.7,
          },
          data: scatterData,
        },
        {
          name: 'Trend line',
          type: 'line',
          data: lineData,
          showSymbol: false,
          lineStyle: {
            type: 'dashed',
            width: 1.5,
          },
          tooltip: { show: false },
        },
        {
          name: 'Selected tract',
          type: 'effectScatter',
          symbolSize: 12,
          data: selectedPointArray,
          rippleEffect: {
            scale: 3.5,
            brushType: 'stroke',
          },
          itemStyle: {
            borderWidth: 1,
          },
          zlevel: 2,
        },
      ],
    },
    true,
  );
}

function updateCharts() {
  if (!hasMetrics.value) return;
  ensureCharts();
  updateParallelChart();
  updateScatterChart();
}

function handleResize() {
  parallelChart?.resize();
  scatterChart?.resize();
}

onMounted(async () => {
  await ensureDataLoaded();
  ensureCharts();
  updateCharts();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  if (parallelChart) {
    parallelChart.dispose();
    parallelChart = null;
  }
  if (scatterChart) {
    scatterChart.dispose();
    scatterChart = null;
  }
  window.removeEventListener('resize', handleResize);
});

watch(
  () => props.selectedTract,
  () => {
    updateCharts();
  },
);
</script>

<template>
  <section class="advanced-panel">
    <header class="advanced-header">
      <h3 class="advanced-title">
        Deep-dive tract analytics
      </h3>
      <p class="advanced-subtitle">
        Multi-metric views of environment, vulnerability, and accessibility for
        the selected census tract, compared to all other tracts.
      </p>
    </header>

    <div v-if="loading && !hasMetrics" class="advanced-placeholder">
      Loading tract metrics…
    </div>
    <div v-else-if="!selectedMetric" class="advanced-placeholder">
      Select a census tract on the map to see detailed analytics.
    </div>
    <div v-else class="charts-grid">
      <div class="chart-panel">
        <div class="panel-title">
          Parallel coordinates: multi-dimensional profile
        </div>
        <div ref="parallelEl" class="chart-box"></div>
        <p class="chart-caption">
          Each gray line is a census tract. The highlighted line is the selected
          tract. Higher values mean higher burden / vulnerability, except the
          accessibility index where higher means better access.
        </p>
      </div>
      <div class="chart-panel">
        <div class="panel-title">
          AI vs. mammography use
        </div>
        <div ref="scatterEl" class="chart-box"></div>
        <p class="chart-caption">
          Each point is a tract, colored by environmental quality. The dashed
          line shows the overall linear trend between accessibility index and
          observed screening use.
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.advanced-panel {
  margin-top: 8px;
  padding: 10px 12px 12px;
  border-radius: 10px;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
}

.advanced-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.advanced-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: #111827;
}

.advanced-subtitle {
  margin: 0;
  font-size: 12px;
  color: #4b5563;
}

.advanced-placeholder {
  margin-top: 6px;
  padding: 16px;
  font-size: 12px;
  color: #6b7280;
  border-radius: 8px;
  background: #f3f4f6;
  text-align: center;
}

.charts-grid {
  margin-top: 8px;
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.1fr);
  gap: 10px;
}

.chart-panel {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.panel-title {
  font-size: 12px;
  font-weight: 600;
  color: #111827;
}

.chart-box {
  width: 100%;
  height: 260px;
  border-radius: 8px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
}

.chart-caption {
  margin: 0;
  font-size: 11px;
  color: #6b7280;
}

@media (max-width: 1024px) {
  .charts-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
