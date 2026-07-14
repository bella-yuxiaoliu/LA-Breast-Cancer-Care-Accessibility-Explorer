<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import * as echarts from 'echarts';
import { loadAccessibilityData } from '../utils/accessibilityData';
import { linearRegression } from '../utils/stats';

const chartEl = ref<HTMLDivElement | null>(null);
let chart: echarts.ECharts | null = null;

async function initChart() {
  if (!chartEl.value) return;
  chart = echarts.init(chartEl.value);

  const data = await loadAccessibilityData();
  const metricsMap = data.metricsMap;

  const points: [number, number][] = [];

  Object.values(metricsMap).forEach((m: any) => {
    const ai = Number(m.accessibility_index);
    const mam = Number(m.mammography_use_50_74);
    if (!Number.isFinite(ai) || !Number.isFinite(mam)) return;
    points.push([ai, mam]);
  });

  if (!points.length) {
    chart.setOption({
      title: {
        text: 'No AI / outcome data available',
        left: 'center',
        top: 'middle',
      },
    });
    return;
  }

  const xs = points.map(([x]) => x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);

  const { a, b, r2 } = linearRegression(points);
  const lineData: [number, number][] = [
    [minX, a * minX + b],
    [maxX, a * maxX + b],
  ];

  chart.setOption({
    title: {
      text: 'Accessibility Index vs mammography use',
      subtext: Number.isFinite(r2)
        ? `CDC PLACES 2023 · women 50–74 (n = ${points.length}, R² ≈ ${r2.toFixed(
            2,
          )})`
        : `CDC PLACES 2023 · women 50–74 (n = ${points.length})`,
      left: 'center',
      top: 4,
      textStyle: { fontSize: 13 },
      subtextStyle: { fontSize: 11 },
    },
    grid: { left: 40, right: 10, top: 48, bottom: 40 },
    tooltip: {
      trigger: 'item',
      formatter: (p: any) =>
        `AI: ${p.data[0].toFixed(1)}<br/>Mammography use: ${p.data[1].toFixed(
          1,
        )}%`,
    },
    xAxis: {
      type: 'value',
      name: 'Accessibility Index (AI)',
      nameLocation: 'middle',
      nameGap: 28,
    },
    yAxis: {
      type: 'value',
      name: 'Mammography use 50–74 (%)',
      nameLocation: 'middle',
      nameGap: 40,
    },
    series: [
      {
        type: 'scatter',
        name: 'Tracts',
        data: points,
        symbolSize: 5,
      },
      {
        type: 'line',
        name: 'Trend',
        data: lineData,
        showSymbol: false,
        lineStyle: { width: 2 },
      },
    ],
  });
}

function handleResize() {
  if (chart) {
    chart.resize();
  }
}

onMounted(() => {
  initChart();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  if (chart) {
    chart.dispose();
    chart = null;
  }
});
</script>

<template>
  <div>
    <div
      ref="chartEl"
      style="
        width: 100%;
        height: 420px;
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        background: #ffffff;
      "
    ></div>
    <p style="font-size: 12px; margin-top: 8px; color: #4b5563;">
      Y-axis: <strong>CDC PLACES 2023</strong> mammography use (%), women 50–74,
      past 2 years, census-tract level. X-axis: Accessibility Index. Further
      right means higher AI; higher means higher observed screening. If AI is
      meaningful, points should trend up-and-to-the-right.
    </p>
  </div>
</template>
