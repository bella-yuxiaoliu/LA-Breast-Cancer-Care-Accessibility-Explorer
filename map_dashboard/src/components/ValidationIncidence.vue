<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import * as echarts from 'echarts';
import { dataUrl } from '../utils/accessibilityData';
import { loadCsvRows, parseNumber } from '../composables/useCsvData';

const chartEl = ref<HTMLDivElement | null>(null);
let chart: echarts.ECharts | null = null;

interface ZoneRow {
  area_id: string;
  area_name: string;
  bc_aair_5yr: number;
  bc_aair_lcl?: number | null;
  bc_aair_ucl?: number | null;
  ai_mean: number;
  n_tracts?: number | null;
}

async function loadData(): Promise<ZoneRow[]> {
  const rows = await loadCsvRows<ZoneRow>(
    dataUrl('la_incidence_zone_ai.csv'),
    (r) => ({
      area_id: r.area_id ?? r.AreaID,
      area_name: r.area_name ?? r.Cities ?? r.Name,
      bc_aair_5yr: parseNumber(r.bc_aair_5yr ?? r.AAIR) ?? NaN,
      bc_aair_lcl: parseNumber(r.bc_aair_lcl ?? r.LCI),
      bc_aair_ucl: parseNumber(r.bc_aair_ucl ?? r.UCI),
      ai_mean: parseNumber(r.ai_mean) ?? NaN,
      n_tracts: parseNumber(r.n_tracts),
    }),
  );
  return rows.filter(
    (r) => Number.isFinite(r.ai_mean) && Number.isFinite(r.bc_aair_5yr),
  );
}

async function initChart() {
  const rows = await loadData();
  if (!chartEl.value) return;
  chart = echarts.init(chartEl.value);

  if (!rows.length) {
    chart.setOption({
      title: {
        text: 'No incidence data loaded',
        left: 'center',
        top: 'middle',
      },
    });
    return;
  }

  const points = rows.map((r) => [r.ai_mean, r.bc_aair_5yr, r]);

  chart.setOption({
    title: {
      text: 'Zone-level AI vs breast cancer incidence',
      subtext: 'California Health Maps, female breast cancer AAIR (5-year)',
      left: 'center',
      top: 4,
      textStyle: { fontSize: 13 },
      subtextStyle: { fontSize: 11 },
    },
    grid: { left: 48, right: 16, top: 48, bottom: 40 },
    tooltip: {
      trigger: 'item',
      formatter: (p: any) => {
        const r: ZoneRow = p.data[2];
        return [
          `<strong>${r.area_name}</strong>`,
          `AI (mean): ${r.ai_mean.toFixed(1)}`,
          `Incidence (AAIR 5y): ${r.bc_aair_5yr.toFixed(1)} / 100k`,
        ].join('<br/>');

      },
    },
    xAxis: {
      type: 'value',
      name: 'Accessibility Index (zone mean)',
      nameLocation: 'middle',
      nameGap: 28,
    },
    yAxis: {
      type: 'value',
      name: 'Incidence (AAIR, per 100k, 5-year)',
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

onMounted(() => {
  initChart();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  chart?.dispose();
});
</script>

<template>
  <div>
    <div
      ref="chartEl"
      style="width: 100%; height: 420px; border: 1px solid #e5e7eb; border-radius: 8px; background: #fff;"
    ></div>
    <p style="font-size: 12px; margin-top: 8px; color: #4b5563;">
      <strong>California Health Maps</strong> female breast cancer incidence
      (age-adjusted incidence rate, AAIR) vs. zone-mean Accessibility Index.
      This view needs a tract-to-CTA-zone crosswalk (see
      <code>DATA_PIPELINE.md</code>) to join AI onto incidence zones; until
      that crosswalk is generated, no zones have a computed AI mean and the
      chart above will show no data.
    </p>
  </div>
</template>
