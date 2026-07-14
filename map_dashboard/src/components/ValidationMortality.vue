<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import * as echarts from 'echarts';
import { dataUrl } from '../utils/accessibilityData';
import { linearRegression } from '../utils/stats';
import { loadCsvRows, parseNumber } from '../composables/useCsvData';

const scatterEl = ref<HTMLDivElement | null>(null);
const boxEl = ref<HTMLDivElement | null>(null);

let scatterChart: echarts.ECharts | null = null;
let boxChart: echarts.ECharts | null = null;

interface MortalityRegion {
  geography_id: string;
  geography_type: string;
  name: string;
  bc_mortality_2018_22: number;
  bc_mortality_lcl?: number | null;
  bc_mortality_ucl?: number | null;
  ai_mean: number;
  ai_q1?: number | null;
  ai_q3?: number | null;
  n_tracts?: number | null;
  population_total?: number | null;
}

async function loadData(): Promise<MortalityRegion[]> {
  const regions = await loadCsvRows<MortalityRegion>(
    dataUrl('la_mortality_ai_regions.csv'),
    (r) => ({
      geography_id: r.geography_id ?? r['Geography ID'],
      geography_type: r.geography_type ?? r['Geography Type'],
      name: r.name ?? r['Name'],
      bc_mortality_2018_22:
        parseNumber(
          r.bc_mortality_2018_22 ??
            r[
              'Female Breast Cancer Deaths (per 100,000 Female Population), 2018-2022'
            ],
        ) ?? NaN,
      bc_mortality_lcl:
        parseNumber(
          r.bc_mortality_lcl ?? r['Lower 95% Confidence Limit, 2018-2022'],
        ) ?? null,
      bc_mortality_ucl:
        parseNumber(
          r.bc_mortality_ucl ?? r['Upper 95% Confidence Limit, 2018-2022'],
        ) ?? null,
      ai_mean: parseNumber(r.ai_mean) ?? NaN,
      ai_q1: parseNumber(r.ai_q1),
      ai_q3: parseNumber(r.ai_q3),
      n_tracts: parseNumber(r.n_tracts),
      population_total: parseNumber(r.population_total),
    }),
  );
  return regions.filter(
    (r) => Number.isFinite(r.ai_mean) && Number.isFinite(r.bc_mortality_2018_22),
  );
}

async function initCharts() {
  const regions = await loadData();
  if (!scatterEl.value || !boxEl.value) return;

  scatterChart = echarts.init(scatterEl.value);
  boxChart = echarts.init(boxEl.value);

  if (!regions.length) {
    const noDataOption = {
      title: {
        text: 'No mortality data loaded',
        left: 'center',
        top: 'middle',
        textStyle: { fontSize: 13 },
      },
    };
    scatterChart.setOption(noDataOption);
    boxChart.setOption(noDataOption);
    return;
  }

  const points: [number, number, MortalityRegion][] = regions.map((r) => [
    r.ai_mean,
    r.bc_mortality_2018_22,
    r,
  ]);

  const xs = points.map(([x]) => x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);

  const { a, b, r2 } = linearRegression(
    points.map(([x, y]) => [x, y]),
  );

  // Scatter
  scatterChart.setOption({
    title: {
      text: 'Regional AI vs breast cancer mortality',
      subtext: Number.isFinite(r2)
        ? `LA County DPH 2018–2022 (n = ${points.length}, R² ≈ ${r2.toFixed(
            2,
          )})`
        : `LA County DPH 2018–2022 (n = ${points.length})`,
      left: 'center',
      top: 4,
      textStyle: { fontSize: 13 },
      subtextStyle: { fontSize: 11 },
    },
    grid: { left: 48, right: 16, top: 48, bottom: 40 },
    tooltip: {
      trigger: 'item',
      formatter: (p: any) => {
        const r: MortalityRegion = p.data[2];
        return [
          `<strong>${r.name}</strong> (${r.geography_type})`,
          `AI (mean): ${r.ai_mean.toFixed(1)}`,
          `Mortality: ${r.bc_mortality_2018_22.toFixed(1)} / 100k`,
          r.population_total
            ? `Population: ${r.population_total.toFixed(0)}`
            : '',
          r.n_tracts ? `Tracts: ${r.n_tracts}` : '',
        ]
          .filter(Boolean)
          .join('<br/>');
      },
    },
    xAxis: {
      type: 'value',
      name: 'Accessibility Index (regional mean)',
      nameLocation: 'middle',
      nameGap: 28,
    },
    yAxis: {
      type: 'value',
      name: 'Breast cancer mortality (per 100k, 2018–2022)',
      nameLocation: 'middle',
      nameGap: 48,
    },
    series: [
      {
        type: 'scatter',
        data: points,
        symbolSize: 7,
        emphasis: { focus: 'series' },
      },
      {
        type: 'line',
        data: [
          [minX, a * minX + b],
          [maxX, a * maxX + b],
        ],
        showSymbol: false,
        lineStyle: { width: 2, type: 'dashed' },
      },
    ],
  });

  // Box-like plot by AI quartile
  const sorted = [...regions].sort((a, b) => a.ai_mean - b.ai_mean);
  const n = sorted.length;
  const groups = [
    sorted.slice(0, Math.floor(n * 0.25)),
    sorted.slice(Math.floor(n * 0.25), Math.floor(n * 0.5)),
    sorted.slice(Math.floor(n * 0.5), Math.floor(n * 0.75)),
    sorted.slice(Math.floor(n * 0.75)),
  ];

  function stats(arr: MortalityRegion[]) {
    const ys2 = arr.map((r) => r.bc_mortality_2018_22).sort((a, b) => a - b);
    if (!ys2.length) return [0, 0, 0, 0, 0];
    const min = ys2[0];
    const max = ys2[ys2.length - 1];
    const q1 = ys2[Math.floor((ys2.length - 1) * 0.25)];
    const med = ys2[Math.floor((ys2.length - 1) * 0.5)];
    const q3 = ys2[Math.floor((ys2.length - 1) * 0.75)];
    return [min, q1, med, q3, max];
  }

  const boxData = groups.map(stats);

  boxChart.setOption({
    title: {
      text: 'Breast cancer mortality by AI quartile',
      left: 'center',
      top: 4,
      textStyle: { fontSize: 13 },
    },
    grid: { left: 40, right: 10, top: 40, bottom: 36 },
    xAxis: {
      type: 'category',
      data: ['Q1 (lowest AI)', 'Q2', 'Q3', 'Q4 (highest AI)'],
    },
    yAxis: {
      type: 'value',
      name: 'Mortality (per 100k)',
      nameLocation: 'middle',
      nameGap: 40,
    },
    series: [
      {
        type: 'boxplot',
        data: boxData,
      },
    ],
  });
}

function handleResize() {
  scatterChart?.resize();
  boxChart?.resize();
}

onMounted(() => {
  initCharts();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  scatterChart?.dispose();
  boxChart?.dispose();
});
</script>

<template>
  <div>
    <div
      ref="scatterEl"
      style="width: 100%; height: 320px; border: 1px solid #e5e7eb; border-radius: 8px; background: #fff;"
    ></div>
    <div
      ref="boxEl"
      style="width: 100%; height: 260px; border: 1px solid #e5e7eb; border-radius: 8px; background: #fff; margin-top: 12px;"
    ></div>
    <p style="font-size: 12px; margin-top: 8px; color: #4b5563;">
      Using LA County DPH <strong>2018–2022</strong> female breast cancer mortality,
      aggregated by geography (city / Health District). X-axis: population-weighted
      mean Accessibility Index for the area; Y-axis: deaths per 100k females.
      The lower panel compares mortality distributions by AI quartiles.
      This shows directional association only, not causality.
    </p>
  </div>
</template>
