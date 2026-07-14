<script setup lang="ts">
import {
  onMounted,
  onBeforeUnmount,
  nextTick,
  ref,
  watch,
  computed,
} from 'vue';
import maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import {
  loadAccessibilityData,
  normalizeTractId,
  haversineKm as haversineKmLonLat,
} from '../utils/accessibilityData';

type MapMode =
  | 'environment'
  | 'vulnerability'
  | 'health'
  | 'socioecon'
  | 'accessibility';

type DailyStopKind = 'start' | 'facility' | 'living' | 'park';

type DailyPlanStop = {
  id: string;
  label: string;
  type: DailyStopKind;
  coords: [number, number];
};

const props = defineProps<{
  selectedTract: string | null;
}>();

const emit = defineEmits<{
  (e: 'tract-selected', tractId: string | null): void;
}>();

const MAP_CONTAINER_ID = 'la-accessibility-map';

// --- zoom 分层相关常量 ---
const ZOOM_NEIGHBORHOOD_START = 10; // >= 10 进入“街区层”
const ZOOM_DETAIL_START = 13;       // >= 13 进入“设施细节层”

const map = ref<maplibregl.Map | null>(null);
const mapMode = ref<MapMode>('environment');

// overview / neighborhood / detail 三个层级，用来控制 UI 和图层
const zoomLevel = ref<'overview' | 'neighborhood' | 'detail'>('overview');

const showFacilities = ref(true);

const showLiving = ref(true);
const showParks = ref(true);
const selectedDestination = ref<{
  name?: string;
  address?: string;
  coords: [number, number];
  type?: string;
} | null>(null);
const startPoint = ref<{ label: string; coords: [number, number] } | null>(
  null,
);
const startInput = ref('');
const pickingStart = ref(false);
const routeStatus = ref('');
const distanceKm = ref<number | null>(null);
const etaMin = ref<number | null>(null);

// multi-stop daily planning demo

const dailyPlanStops = ref<DailyPlanStop[]>([]);
const dailyPlanTotalKm = ref<number | null>(null);
const dailyPlanStatus = ref('');

const metricsById = ref<Record<string, any>>({});

const facilities = ref<any[]>([]);
const livingResources = ref<any[]>([]);
const parks = ref<any[]>([]);

const focusMin = ref(90);

const radiusKm = ref(10);
const radiusCenterMode = ref<'tract' | 'start'>('tract');

const radiusFacilitiesCount = ref(0);
const radiusLivingCount = ref(0);
const radiusParksCount = ref(0);

// 当前 hover 的 tract 信息（用于右上角卡片）
const hoveredTractId = ref<string | null>(null);
const hoveredTract = ref<any | null>(null);

const hasRadiusCenter = computed(() => {
  return !!getRadiusCenter();
});

const radiusCenterLabel = computed(() => {
  const fromLabel =
    radiusCenterMode.value === 'start' ? 'route start' : 'selected tract';
  if (!props.selectedTract && radiusCenterMode.value === 'tract') {
    return 'Select a tract on the map to center the lens.';
  }
  if (!startPoint.value && radiusCenterMode.value === 'start') {
    return 'Pick a route start to center the lens.';
  }
  return `Lens centered on ${fromLabel}.`;
});


const mapModeLabel = computed(() => {
  switch (mapMode.value) {
    case 'environment':
      return 'Environment quality';
    case 'vulnerability':
      return 'Population vulnerability';
    case 'health':
      return 'Health burden';
    case 'socioecon':
      return 'Socioeconomic stress';
    case 'accessibility':
      return 'Accessibility Index';
    default:
      return '';
  }
});

const modeHint = computed(() => {
  switch (mapMode.value) {
    case 'environment':
      return 'Higher values = better environmental quality.';
    case 'vulnerability':
      return 'Higher values = more vulnerable populations.';
    case 'health':
      return 'Higher values = heavier health burden.';
    case 'socioecon':
      return 'Higher values = stronger socioeconomic stress.';
    case 'accessibility':
      return 'Higher values = better overall accessibility.';
    default:
      return '';
  }
});

// 根据当前 map zoom 值更新 zoomLevel（overview / neighborhood / detail）
function updateZoomLevel() {
  const m = map.value;
  if (!m) return;
  const z = m.getZoom();

  if (z < ZOOM_NEIGHBORHOOD_START) {
    zoomLevel.value = 'overview';
  } else if (z < ZOOM_DETAIL_START) {
    zoomLevel.value = 'neighborhood';
  } else {
    zoomLevel.value = 'detail';
  }
}



function getModeField(mode: MapMode): string {
  switch (mode) {
    case 'environment':
      return 'env_quality';
    case 'vulnerability':
      return 'vulnerability';
    case 'health':
      return 'health_burden_index';
    case 'socioecon':
      return 'socioecon_index';
    case 'accessibility':
      return 'accessibility_index';
    default:
      return 'env_quality';
  }
}

function getFillColorExpression(mode: MapMode): any[] {
  const field = getModeField(mode);

  // vulnerability / health / socioecon: higher = worse
  if (mode === 'health' || mode === 'socioecon' || mode === 'vulnerability') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', field], 50],
      0,
      '#e0f2f1',
      25,
      '#a7ffeb',
      50,
      '#ffecb3',
      75,
      '#ffb74d',
      100,
      '#e53935',
    ];
  }

  // Environment / AI: higher = better
  return [
    'interpolate',
    ['linear'],
    ['coalesce', ['get', field], 50],
    0,
    '#fee5f0',
    25,
    '#fbb4b9',
    50,
    '#f768a1',
    75,
    '#c51b8a',
    100,
    '#7a0177',
  ];
}

function updateChoroplethPaint() {
  const m = map.value;
  if (!m || !m.getLayer('tract-fill')) return;
  m.setPaintProperty(
    'tract-fill',
    'fill-color',
    getFillColorExpression(mapMode.value),
  );
}

function getFocusFilter(): any[] {
  const field = getModeField(mapMode.value);
  return [
    '>=',
    ['coalesce', ['get', field], 0],
    focusMin.value,
  ];
}

function initFocusLayer() {
  const m = map.value;
  if (!m || !m.getSource('la-tracts')) return;

  if (!m.getLayer('tract-fill-focus')) {
    m.addLayer({
      id: 'tract-fill-focus',
      type: 'fill',
      source: 'la-tracts',
      paint: {
        'fill-color': getFillColorExpression(mapMode.value) as any,
        'fill-opacity': 0.85,
      },
      filter: getFocusFilter() as any,
    });
  }
}

function updateFocusLayer() {
  const m = map.value;
  if (!m || !m.getLayer('tract-fill-focus')) return;

  m.setPaintProperty(
    'tract-fill-focus',
    'fill-color',
    getFillColorExpression(mapMode.value),
  );
  m.setFilter('tract-fill-focus', getFocusFilter() as any);
}

function updateLayerVisibility() {
  const m = map.value;
  if (!m) return;
  if (m.getLayer('facilities-circle')) {
    m.setLayoutProperty(
      'facilities-circle',
      'visibility',
      showFacilities.value ? 'visible' : 'none',
    );
  }
  if (m.getLayer('living-circle')) {
    m.setLayoutProperty(
      'living-circle',
      'visibility',
      showLiving.value ? 'visible' : 'none',
    );
  }
  if (m.getLayer('parks-circle')) {
    m.setLayoutProperty(
      'parks-circle',
      'visibility',
      showParks.value ? 'visible' : 'none',
    );
  }
}

function setSelectedTractOnMap(id: string | null) {
  const m = map.value;
  if (!m || !m.getLayer('tract-outline-selected')) return;

  const filter = id
    ? ['==', ['get', 'tract_id'], id]
    : ['==', ['get', 'tract_id'], ''];
  m.setFilter('tract-outline-selected', filter as any);

  if (id) {
    const metric = metricsById.value[id];
    if (
      metric &&
      typeof metric.lon === 'number' &&
      typeof metric.lat === 'number'
    ) {
      m.flyTo({
        center: [metric.lon, metric.lat],
        zoom: Math.max(m.getZoom(), ZOOM_NEIGHBORHOOD_START + 1),
        essential: false,
      });
    }
  }
}


function haversineKm(a: [number, number], b: [number, number]): number {
  return haversineKmLonLat(a[0], a[1], b[0], b[1]);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[ch] as string,
  );
}

function getRadiusCenter(): [number, number] | null {
  if (radiusCenterMode.value === 'start' && startPoint.value) {
    return startPoint.value.coords;
  }
  const id = props.selectedTract;
  if (!id) return null;
  const metric = metricsById.value[id];
  if (!metric || typeof metric.lon !== 'number' || typeof metric.lat !== 'number') {
    return null;
  }
  return [metric.lon, metric.lat];
}

function buildCircleFeature(
  center: [number, number],
  radiusKmValue: number,
): FeatureCollection {
  const [lon, lat] = center;
  const steps = 80;
  const R = 6371;
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const d = radiusKmValue / R;

  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * 2 * Math.PI;
    const lat2 = Math.asin(
      Math.sin(latRad) * Math.cos(d) +
        Math.cos(latRad) * Math.sin(d) * Math.cos(bearing),
    );
    const lon2 =
      lonRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(d) * Math.cos(latRad),
        Math.cos(d) - Math.sin(latRad) * Math.sin(lat2),
      );
    coords.push([(lon2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [coords],
        },
        properties: {},
      },
    ],
  };
}

function ensureRadiusLayers() {
  const m = map.value;
  if (!m) return;

  if (!m.getLayer('radius-fill')) {
    m.addLayer({
      id: 'radius-fill',
      type: 'fill',
      source: 'radius-circle',
      minzoom: ZOOM_NEIGHBORHOOD_START,
      paint: {
        'fill-color': '#dbeafe',
        'fill-opacity': 0.35,
      },
    });
  }

  if (!m.getLayer('radius-outline')) {
    m.addLayer({
      id: 'radius-outline',
      type: 'line',
      source: 'radius-circle',
      minzoom: ZOOM_NEIGHBORHOOD_START,
      paint: {
        'line-color': '#2563eb',
        'line-width': 2,
        'line-dasharray': [2, 2],
      },
    });
  }

}

function reorderOverlayLayers() {
  const m = map.value;
  if (!m) return;

  // 1）让高分段填色在半径圈下面（避免把蓝圈盖掉）
  if (m.getLayer('tract-fill-focus') && m.getLayer('radius-fill')) {
    // 把 tract-fill-focus 移到 radius-fill 之前 → radius-fill / outline 在上面
    m.moveLayer('tract-fill-focus', 'radius-fill');
  }

  // 2）把路线相关图层都移到最顶层（避免被任何填色盖住）
  const topLayers = [
    'route-line',
    'route-points',
    'daily-plan-line',
    'daily-plan-stops',
    'daily-plan-labels',
  ];

  for (const id of topLayers) {
    if (m.getLayer(id)) {
      // 不传 beforeId → 直接移到最顶层
      m.moveLayer(id);
    }
  }
}

function findNearestByCoords(
  items: any[],
  center: [number, number],
): any | null {
  let best: any | null = null;
  let bestDist = Infinity;

  for (const item of items) {
    if (
      typeof (item as any).lon !== 'number' ||
      typeof (item as any).lat !== 'number'
    ) {
      continue;
    }
    const d = haversineKm(center, [(item as any).lon, (item as any).lat]);
    if (d < bestDist) {
      bestDist = d;
      best = item;
    }
  }

  return best;
}


function countWithinRadius(
  items: any[],
  center: [number, number],
  radiusKmValue: number,
): number {
  return items.reduce((acc, item) => {
    if (
      typeof item.lon !== 'number' ||
      typeof item.lat !== 'number'
    ) {
      return acc;
    }
    const d = haversineKm(center, [item.lon, item.lat]);
    return d <= radiusKmValue ? acc + 1 : acc;
  }, 0);
}

function updateRadiusGraphics() {
  const m = map.value;
  if (!m) return;
  const src = m.getSource('radius-circle') as
    | maplibregl.GeoJSONSource
    | undefined;
  if (!src) return;

  const center = getRadiusCenter();
  if (!center) {
    src.setData({ type: 'FeatureCollection', features: [] });
    radiusFacilitiesCount.value = 0;
    radiusLivingCount.value = 0;
    radiusParksCount.value = 0;
    return;
  }

  src.setData(buildCircleFeature(center, radiusKm.value));

  radiusFacilitiesCount.value = countWithinRadius(
    facilities.value,
    center,
    radiusKm.value,
  );
  radiusLivingCount.value = countWithinRadius(
    livingResources.value,
    center,
    radiusKm.value,
  );
  radiusParksCount.value = countWithinRadius(
    parks.value,
    center,
    radiusKm.value,
  );
}


function updateRouteGraphics() {
  const m = map.value;
  if (!m) return;
  const lineSrc = m.getSource('route-line') as
    | maplibregl.GeoJSONSource
    | undefined;
  const pointSrc = m.getSource('route-points') as
    | maplibregl.GeoJSONSource
    | undefined;
  if (!lineSrc || !pointSrc) return;

  if (!selectedDestination.value || !startPoint.value) {
    lineSrc.setData({ type: 'FeatureCollection', features: [] });
    pointSrc.setData({
      type: 'FeatureCollection',
      features: selectedDestination.value
        ? [
            {
              type: 'Feature',
              geometry: {
                type: 'Point',
                coordinates: selectedDestination.value.coords,
              },
              properties: {
                role: 'dest',
                name: selectedDestination.value.name,
              },
            },
          ]
        : [],
    });
    if (m.getLayer('route-line')) {
      m.setLayoutProperty('route-line', 'visibility', 'none');
    }
    distanceKm.value = null;
    etaMin.value = null;

    clearDailyPlan();
    return;
  }

  const coords: [number, number][] = [
    startPoint.value.coords,
    selectedDestination.value.coords,
  ];

  const data: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
        properties: {},
      },
    ],
  };
  lineSrc.setData(data as any);
  pointSrc.setData({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: startPoint.value.coords },
        properties: { role: 'start', label: startPoint.value.label },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: selectedDestination.value.coords },
        properties: { role: 'dest', name: selectedDestination.value.name },
      },
    ],
  });
  m.setLayoutProperty('route-line', 'visibility', 'visible');

  const km = haversineKm(coords[0], coords[1]);
  distanceKm.value = Number(km.toFixed(1));
  // Assume 50 km/h average car speed for a quick ETA.
  etaMin.value = Number(((km / 50) * 60).toFixed(0));
  routeStatus.value =
    'Straight-line path drawn. Distance and ETA are approximate.';

  // refresh multi-stop daily plan
  buildDailyPlanFromCurrentSetup();
}

function buildDailyPlanFromCurrentSetup() {
  const m = map.value;
  if (!m) return;

  // 只要求有 startPoint，就可以做 “最近资源” 的分析
  if (!startPoint.value) {
    dailyPlanStops.value = [];
    dailyPlanTotalKm.value = null;
    dailyPlanStatus.value = '';
    updateDailyPlanGraphics();
    return;
  }

  const startCoords = startPoint.value.coords;

  // 以 start 为中心分别找最近的三类资源
  const nearestFacility = findNearestByCoords(facilities.value, startCoords);
  const nearestLiving = findNearestByCoords(livingResources.value, startCoords);
  const nearestPark = findNearestByCoords(parks.value, startCoords);

  const stops: DailyPlanStop[] = [
    {
      id: 'start',
      label: startPoint.value.label || 'Start',
      type: 'start',
      coords: startCoords,
    },
  ];

  if (nearestFacility) {
    stops.push({
      id: `facility-${(nearestFacility as any).id ?? 0}`,
      label: (nearestFacility as any).name || 'Care site',
      type: 'facility',
      coords: [(nearestFacility as any).lon, (nearestFacility as any).lat],
    });
  }

  if (nearestLiving) {
    stops.push({
      id: `living-${(nearestLiving as any).id ?? 0}`,
      label: (nearestLiving as any).name || 'Food / daily needs',
      type: 'living',
      coords: [(nearestLiving as any).lon, (nearestLiving as any).lat],
    });
  }

  if (nearestPark) {
    stops.push({
      id: `park-${(nearestPark as any).id ?? 0}`,
      label: (nearestPark as any).name || 'Park',
      type: 'park',
      coords: [(nearestPark as any).lon, (nearestPark as any).lat],
    });
  }

  // 没有任何资源就清空
  if (stops.length < 2) {
    dailyPlanStops.value = [];
    dailyPlanTotalKm.value = null;
    dailyPlanStatus.value =
      'Daily plan could not be built because nearby resources are missing.';
    updateDailyPlanGraphics();
    return;
  }

  dailyPlanStops.value = stops;
  dailyPlanStatus.value =
    'Lines show straight-line distance from the start point to the nearest care, living-resource, and park locations.';
  updateDailyPlanGraphics();
}

function updateDailyPlanGraphics() {
  const m = map.value;
  if (!m) return;

  const lineSrc = m.getSource('daily-plan-line') as
    | maplibregl.GeoJSONSource
    | undefined;
  const stopSrc = m.getSource('daily-plan-stops') as
    | maplibregl.GeoJSONSource
    | undefined;

  if (!lineSrc || !stopSrc) return;

  if (dailyPlanStops.value.length < 2) {
    lineSrc.setData({ type: 'FeatureCollection', features: [] });
    stopSrc.setData({ type: 'FeatureCollection', features: [] });

    if (m.getLayer('daily-plan-line')) {
      m.setLayoutProperty('daily-plan-line', 'visibility', 'none');
    }
    if (m.getLayer('daily-plan-stops')) {
      m.setLayoutProperty('daily-plan-stops', 'visibility', 'none');
    }
    if (m.getLayer('daily-plan-labels')) {
      m.setLayoutProperty('daily-plan-labels', 'visibility', 'none');
    }

    dailyPlanTotalKm.value = null;
    return;
  }

  const lineFeatures: any[] = [];
  let totalKm = 0;

  // 第一个元素就是 start，其余是三类最近资源
  const [startStop, ...otherStops] = dailyPlanStops.value;

  otherStops.forEach((to, index) => {
    lineFeatures.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        // 关键改动：每条线都从 start 连到对应资源
        coordinates: [startStop.coords, to.coords],
      },
      properties: {
        type: to.type,        // 用资源类型来控制颜色
        segmentIndex: index,
      },
    });

    totalKm += haversineKm(startStop.coords, to.coords);
  });

  const stopFeatures = dailyPlanStops.value.map((stop, index) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: stop.coords,
    },
    properties: {
      type: stop.type,
      label: stop.label,
      order: index + 1,
    },
  }));

  lineSrc.setData({
    type: 'FeatureCollection',
    features: lineFeatures,
  } as any);

  stopSrc.setData({
    type: 'FeatureCollection',
    features: stopFeatures,
  } as any);

  if (m.getLayer('daily-plan-line')) {
    m.setLayoutProperty('daily-plan-line', 'visibility', 'visible');
  }
  if (m.getLayer('daily-plan-stops')) {
    m.setLayoutProperty('daily-plan-stops', 'visibility', 'visible');
  }
  if (m.getLayer('daily-plan-labels')) {
    m.setLayoutProperty('daily-plan-labels', 'visibility', 'visible');
  }

  // 这里的 totalKm 现在是三条射线长度的总和
  dailyPlanTotalKm.value = Number(totalKm.toFixed(1));
}


function clearDailyPlan() {
  dailyPlanStops.value = [];
  dailyPlanTotalKm.value = null;
  dailyPlanStatus.value = '';

  const m = map.value;
  if (!m) return;

  const lineSrc = m.getSource('daily-plan-line') as
    | maplibregl.GeoJSONSource
    | undefined;
  const stopSrc = m.getSource('daily-plan-stops') as
    | maplibregl.GeoJSONSource
    | undefined;

  if (lineSrc) {
    lineSrc.setData({ type: 'FeatureCollection', features: [] });
  }
  if (stopSrc) {
    stopSrc.setData({ type: 'FeatureCollection', features: [] });
  }

  if (m.getLayer('daily-plan-line')) {
    m.setLayoutProperty('daily-plan-line', 'visibility', 'none');
  }
  if (m.getLayer('daily-plan-stops')) {
    m.setLayoutProperty('daily-plan-stops', 'visibility', 'none');
  }
  if (m.getLayer('daily-plan-labels')) {
    m.setLayoutProperty('daily-plan-labels', 'visibility', 'none');
  }
}

function clearRoute() {
  selectedDestination.value = null;
  startPoint.value = null;
  startInput.value = '';
  pickingStart.value = false;
  routeStatus.value = '';
  distanceKm.value = null;
  etaMin.value = null;

  const m = map.value;
  if (!m) return;

  const lineSrc = m.getSource('route-line') as
    | maplibregl.GeoJSONSource
    | undefined;
  const pointSrc = m.getSource('route-points') as
    | maplibregl.GeoJSONSource
    | undefined;

  if (lineSrc) {
    lineSrc.setData({ type: 'FeatureCollection', features: [] });
  }
  if (pointSrc) {
    pointSrc.setData({ type: 'FeatureCollection', features: [] });
  }

  if (m.getLayer('route-line')) {
    m.setLayoutProperty('route-line', 'visibility', 'none');
  }

  clearDailyPlan();
}


function setDestinationFromFeature(
  propsAny: any,
  lngLat: maplibregl.LngLat,
) {
  const coords: [number, number] = [lngLat.lng, lngLat.lat];
  selectedDestination.value = {
    name: propsAny.name || propsAny.type || 'Selected point',
    address:
      propsAny.address ||
      propsAny.Location ||
      propsAny.city ||
      propsAny.county ||
      '',
    coords,
    type: propsAny.type || propsAny.subtype || '',
  };
  startPoint.value = null;
  startInput.value = '';
  distanceKm.value = null;
  etaMin.value = null;

  // reset the multi-stop example plan until we know the start
  clearDailyPlan();

  beginPickStart();
  routeStatus.value =
    'Destination selected. Now choose a starting point using the map or buttons.';
  updateRouteGraphics();
}


function setStartFromInput() {
  const trimmed = startInput.value.trim();
  const [lonStr, latStr] = trimmed.split(',').map((t) => t.trim());
  const lon = parseFloat(lonStr);
  const lat = parseFloat(latStr);
  if (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  ) {
    startPoint.value = {
      label: 'Typed start',
      coords: [lon, lat],
    };
    pickingStart.value = false;
    if (map.value) {
      map.value.getCanvas().style.cursor = '';
    }
    routeStatus.value = 'Start set from manual coordinates.';
    updateRouteGraphics();
  } else {
    routeStatus.value =
      'Please enter coordinates as "lon, lat", e.g., -118.25, 34.05.';
  }
}

function beginPickStart() {
  if (!map.value) return;
  pickingStart.value = true;
  routeStatus.value =
    'Click on the map to choose a starting point, or use the buttons below.';
  map.value.getCanvas().style.cursor = 'crosshair';
}


function useGeolocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    routeStatus.value = 'Geolocation is not available in this browser.';
    return;
  }
  routeStatus.value = 'Locating...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { longitude, latitude } = pos.coords;
      startPoint.value = {
        label: 'My location',
        coords: [longitude, latitude],
      };
      pickingStart.value = false;
      if (map.value) {
        map.value.getCanvas().style.cursor = '';
      }
      routeStatus.value = 'Start set from your current location.';
      updateRouteGraphics();
    },
    () => {
      routeStatus.value = 'Could not get your location.';
    },
  );
}

async function initMap() {
  await nextTick();
  const container = document.getElementById(MAP_CONTAINER_ID);
  if (!container) return;

  const m = new maplibregl.Map({
    container: MAP_CONTAINER_ID,
    style:
      'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    center: [-118.25, 34.05],
    zoom: 9,
  });
  map.value = m;
  updateZoomLevel();
  m.on('zoomend', updateZoomLevel);


  m.addControl(new maplibregl.NavigationControl(), 'bottom-right');

  const popup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
  });

  m.on('load', async () => {
    const data = await loadAccessibilityData();
    metricsById.value = data.metricsMap;
    facilities.value = data.facilities;
    livingResources.value = data.livingResources;
    parks.value = data.parks ?? [];
    console.log('Accessibility data loaded', {
      facilities: facilities.value.length,
      living: livingResources.value.length,
      parks: parks.value.length,
      sampleLiving: livingResources.value.slice(0, 2),
      samplePark: parks.value.slice(0, 2),
    });

    // GeoJSON
    m.addSource('la-tracts', {
      type: 'geojson',
      data: data.geojson,
    });

    // Medical & living resource points
    m.addSource('facilities', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: facilities.value.map((f) => ({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [f.lon, f.lat],
          },
          properties: f,
        })),
      },
    });

    m.addSource('living', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: livingResources.value.map((p) => ({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [p.lon, p.lat],
          },
          properties: p,
        })),
      },
    });

    m.addSource('parks', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: parks.value.map((p) => ({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [p.lon, p.lat],
          },
          properties: p,
        })),
      },
    });

    m.addSource('route-line', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    m.addSource('route-points', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    // daily planning demo: polyline + stops


    m.addSource('daily-plan-line', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    m.addSource('daily-plan-stops', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });

      m.addSource('radius-circle', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });

    // Tract fill
    m.addLayer({
      id: 'tract-fill',
      type: 'fill',
      source: 'la-tracts',
      paint: {
        'fill-color': getFillColorExpression(mapMode.value) as any,
        'fill-opacity': 0.75,
      },
    });

    // Tract boundary
    m.addLayer({
      id: 'tract-outline',
      type: 'line',
      source: 'la-tracts',
      paint: {
        'line-color': '#ffffff',
        'line-width': 0.35,
      },
    });

    // Selected tract outline
    m.addLayer({
      id: 'tract-outline-selected',
      type: 'line',
      source: 'la-tracts',
      paint: {
        'line-color': '#f97316',
        'line-width': 2,
      },
      filter: ['==', ['get', 'tract_id'], ''],
    });

    m.addLayer({
      id: 'route-line',
      type: 'line',
      source: 'route-line',
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': '#0ea5e9',
        'line-width': 4,
        'line-opacity': 0.85,
        'line-dasharray': [1.5, 1.5],
      },
    });

    m.addLayer({
      id: 'route-points',
      type: 'circle',
      source: 'route-points',
      paint: {
        'circle-radius': 6,
        'circle-color': [
          'case',
          ['==', ['get', 'role'], 'start'],
          '#0ea5e9',
          '#f97316',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });


    // multi-stop daily plan: start → care → food → park
    m.addLayer({
      id: 'daily-plan-line',
      type: 'line',
      source: 'daily-plan-line',
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: 'none',
      },
      paint: {
        'line-width': 4,
        'line-opacity': 0.9,
        'line-color': [
          'match',
          ['get', 'type'],
          'facility',
          '#6366f1',
          'living',
          '#16a34a',
          'park',
          '#22c55e',
          'start',
          '#0ea5e9',
          '#6366f1',
        ],
      },
    });

    m.addLayer({
      id: 'daily-plan-stops',
      type: 'circle',
      source: 'daily-plan-stops',
      layout: {
        visibility: 'none',
      },
      paint: {
        'circle-radius': 7,
        'circle-color': [
          'match',
          ['get', 'type'],
          'start',
          '#0ea5e9',
          'facility',
          '#6366f1',
          'living',
          '#22c55e',
          'park',
          '#16a34a',
          '#6b7280',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });

    m.addLayer({
      id: 'daily-plan-labels',
      type: 'symbol',
      source: 'daily-plan-stops',

      layout: {
        visibility: 'none',
        'text-field': ['to-string', ['get', 'order']],
        'text-size': 11,
        'text-offset': [0, 0.9],
      },
      paint: {
        'text-color': '#111827',
        'text-halo-color': '#ffffff',
        'text-halo-width': 1.5,
      },
    });

    // Double disadvantage: ...




    // Double disadvantage: high environmental burden + poor medical access
    m.addLayer({
      id: 'tract-double-disadv',
      type: 'line',
      source: 'la-tracts',
      paint: {
        'line-color': '#ef4444',
        'line-width': 2,
        'line-dasharray': [2, 2],
      },
      filter: [
        'all',
        ['>=', ['coalesce', ['get', 'env_burden_index'], 0], 70],
        ['<=', ['coalesce', ['get', 'medical_access'], 50], 40],
      ],
    });

    // Medical points
    m.addLayer({
      id: 'facilities-circle',
      type: 'circle',
      source: 'facilities',
      minzoom: ZOOM_NEIGHBORHOOD_START,
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'cases_per_year'], 0],
          0,
          4,
          500,
          6,
          2000,
          10,
        ],
        'circle-color': '#f97316',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
        'circle-opacity': 0.95,
      },
    });

    // Living resource points
    m.addLayer({
      id: 'living-circle',
      type: 'circle',
      source: 'living',
      minzoom: ZOOM_NEIGHBORHOOD_START,
      paint: {
        'circle-radius': 4,
        'circle-color': '#2563eb',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1,
        'circle-opacity': 0.9,
      },
    });

    // Parks
    m.addLayer({
      id: 'parks-circle',
      type: 'circle',
      source: 'parks',
      minzoom: ZOOM_NEIGHBORHOOD_START,
      paint: {
        'circle-radius': 4,
        'circle-color': '#16a34a',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1,
        'circle-opacity': 0.85,
      },
    });

    updateLayerVisibility();
    ensureRadiusLayers();
    initFocusLayer();
    updateRadiusGraphics();
    updateFocusLayer();
    reorderOverlayLayers();

    // tract hover：更新 Vue 里的 hoveredTract，用于右上角信息卡片
    m.on('mousemove', 'tract-fill', (e) => {
      if (!e.features || !e.features.length) return;
      const feature: any = e.features[0];
      const props = feature.properties || {};
      const id =
        normalizeTractId(props.tract_id) ??
        normalizeTractId(props.Tract);
      if (!id) return;

      const metric = metricsById.value[id] || props;

      hoveredTractId.value = id;
      hoveredTract.value = {
        id,
        location:
          metric.location ?? props.ApproxLoc ?? 'Unknown location',
        accessibility_index: metric.accessibility_index,
        env_quality: metric.env_quality,
        vulnerability: metric.vulnerability,
        health_burden_index: metric.health_burden_index,
        socioecon_index: metric.socioecon_index,
      };
    });

    m.on('mouseleave', 'tract-fill', () => {
      hoveredTractId.value = null;
      hoveredTract.value = null;
    });


    // Click tract → select
    m.on('click', 'tract-fill', (e) => {
      if (pickingStart.value) return;
      if (!e.features || !e.features.length) return;
      const propsAny: any = e.features[0].properties;
      const id =
        normalizeTractId(propsAny.tract_id) ??
        normalizeTractId(propsAny.Tract);
      if (!id) return;
      emit('tract-selected', id);
      setSelectedTractOnMap(id);
    });

    // Medical facility tooltip
    m.on('mouseenter', 'facilities-circle', () => {
      m.getCanvas().style.cursor = 'pointer';
    });
    m.on('mouseleave', 'facilities-circle', () => {
      m.getCanvas().style.cursor = '';
      popup.remove();
    });

    m.on('mousemove', 'facilities-circle', (e) => {
      if (!e.features || !e.features.length) return;
      const propsAny: any = e.features[0].properties;
      const html = `
        <div style="font-size:11px; line-height:1.4;">
          <div style="font-weight:600;margin-bottom:2px;">${escapeHtml(propsAny.name)}</div>
          <div>Type: ${escapeHtml(propsAny.type)}</div>
          <div>BCSS: ${escapeHtml(propsAny.bcss_score ?? 'N/A')}</div>
          <div>Cases / year: ${escapeHtml(propsAny.cases_per_year ?? 'N/A')}</div>
        </div>
      `;
      popup.setLngLat(e.lngLat).setHTML(html).addTo(m);
    });

    m.on('click', 'facilities-circle', (e) => {
      if (pickingStart.value) return;
      if (!e.features || !e.features.length) return;
      const propsAny: any = e.features[0].properties;
      setDestinationFromFeature(propsAny, e.lngLat);
    });

    // Parks tooltip
    m.on('mouseenter', 'parks-circle', () => {
      m.getCanvas().style.cursor = 'pointer';
    });
    m.on('mouseleave', 'parks-circle', () => {
      m.getCanvas().style.cursor = '';
      popup.remove();
    });
    m.on('mousemove', 'parks-circle', (e) => {
      if (!e.features || !e.features.length) return;
      const propsAny: any = e.features[0].properties;
      const html = `
        <div style="font-size:11px; line-height:1.4;">
          <div style="font-weight:600;margin-bottom:2px;">${escapeHtml(propsAny.name || 'Park')}</div>
          <div>${escapeHtml(propsAny.address || '')}</div>
        </div>
      `;
      popup.setLngLat(e.lngLat).setHTML(html).addTo(m);
    });

    m.on('click', 'living-circle', (e) => {
      if (pickingStart.value) return;
      if (!e.features || !e.features.length) return;
      const propsAny: any = e.features[0].properties;
      setDestinationFromFeature(propsAny, e.lngLat);
    });

    m.on('click', 'parks-circle', (e) => {
      if (pickingStart.value) return;
      if (!e.features || !e.features.length) return;
      const propsAny: any = e.features[0].properties;
      setDestinationFromFeature(propsAny, e.lngLat);
    });

    m.on('click', (e) => {
      if (!pickingStart.value) return;
      startPoint.value = {
        label: 'Picked on map',
        coords: [e.lngLat.lng, e.lngLat.lat],
      };
      pickingStart.value = false;
      m.getCanvas().style.cursor = '';
      routeStatus.value = 'Start set from map click.';
      updateRouteGraphics();
    });
  });
}

onMounted(() => {
  initMap();
});

onBeforeUnmount(() => {
  if (map.value) {
    map.value.remove();
    map.value = null;
  }
});

watch(mapMode, () => {
  updateChoroplethPaint();
  updateFocusLayer();
});

watch([showFacilities, showLiving], () => {
  updateLayerVisibility();
});

watch(showParks, () => {
  updateLayerVisibility();
});

watch(
  () => props.selectedTract,
  (id) => {
    if (!id) {
      setSelectedTractOnMap(null);
      updateRadiusGraphics();
      return;
    }
    setSelectedTractOnMap(id);
    updateRadiusGraphics();
  },
);

watch(startPoint, () => {
  updateRadiusGraphics();
});

watch(radiusKm, () => {
  updateRadiusGraphics();
});

watch(radiusCenterMode, () => {
  updateRadiusGraphics();
});

watch(focusMin, () => {
  updateFocusLayer();
});
</script>




<template>
  <div class="map-wrapper">
    <div :id="MAP_CONTAINER_ID" class="map-container"></div>

    <!-- Top-left: mode toggle + layer switches -->
    <div class="map-overlay map-controls">
      <div class="control-title">Map view</div>
      <div class="zoom-level-label">
        <span v-if="zoomLevel === 'overview'">
          Current layer: <strong>County overview</strong> (risk by tract)
        </span>
        <span v-else-if="zoomLevel === 'neighborhood'">
          Current layer: <strong>Neighborhood</strong> (resources within radius)
        </span>
        <span v-else>
          Current layer: <strong>Facility detail</strong> (routes & daily plan)
        </span>
      </div>
      <div class="mode-buttons">
        <button
          class="mode-btn"
          :class="{ active: mapMode === 'environment' }"
          @click="mapMode = 'environment'"
        >
          Environment
        </button>
        <button
          class="mode-btn"
          :class="{ active: mapMode === 'vulnerability' }"
          @click="mapMode = 'vulnerability'"
        >
          Vulnerability
        </button>
        <button
          class="mode-btn"
          :class="{ active: mapMode === 'health' }"
          @click="mapMode = 'health'"
        >
          Health
        </button>
        <button
          class="mode-btn"
          :class="{ active: mapMode === 'socioecon' }"
          @click="mapMode = 'socioecon'"
        >
          Socioeconomic
        </button>
        <button
          class="mode-btn"
          :class="{ active: mapMode === 'accessibility' }"
          @click="mapMode = 'accessibility'"
        >
          AI
        </button>
      </div>

      <div class="control-subtext">
        {{ mapModeLabel }} — {{ modeHint }}
      </div>

      <div class="layer-toggles">
        <label>
          <input v-model="showFacilities" type="checkbox" />
          <span>Medical facilities</span>
        </label>
        <label>
          <input v-model="showLiving" type="checkbox" />
          <span>Living resources</span>
        </label>
        <label>
          <input v-model="showParks" type="checkbox" />
          <span>Parks</span>
        </label>
        <div class="legend-note">
          Red dashed outlines highlight tracts with
          <strong>high env. burden</strong> and
          <strong>poor medical access</strong>.
        </div>
      </div>
      <div class="focus-panel">
        <div class="focus-header">
          <span class="focus-title">Highlight high-percentile tracts</span>
          <span class="focus-value">
            {{ focusMin }}–100
          </span>
        </div>
        <input
          v-model.number="focusMin"
          class="focus-slider"
          type="range"
          min="0"
          max="90"
          step="5"
        />
        <div class="focus-caption">
          Tracts below this percentile remain on the map but are softly de-emphasized.
        </div>
      </div>
    </div>

    <!-- Top-right: hovered tract summary card -->
    <div
      v-if="hoveredTract"
      class="map-overlay tract-hover-panel"
    >
      <div class="th-header">
        <div class="th-tag">Hover detail</div>
        <div class="th-title">
          <span class="th-location">
            {{ hoveredTract.location || 'Unknown location' }}
          </span>
          <span class="th-tract-id">
            Tract {{ hoveredTract.id }}
          </span>
        </div>
      </div>

      <div class="th-main-metric">
        <div class="th-main-label">Accessibility index</div>
        <div class="th-main-value">
          {{
            hoveredTract.accessibility_index != null
              ? hoveredTract.accessibility_index.toFixed(1)
              : 'N/A'
          }}
        </div>
      </div>

      <div class="th-metrics-grid">
        <div class="th-metric-row">
          <div class="th-metric-label">Environment</div>
          <div class="th-metric-bar">
            <div
              class="th-metric-bar-fill is-good"
              :style="{
                width:
                  ((hoveredTract.env_quality ?? 0) > 100
                    ? 100
                    : (hoveredTract.env_quality ?? 0)) + '%',
              }"
            ></div>
          </div>
          <div class="th-metric-value">
            {{
              hoveredTract.env_quality != null
                ? hoveredTract.env_quality.toFixed(1)
                : 'N/A'
            }}
          </div>
        </div>

        <div class="th-metric-row">
          <div class="th-metric-label">Health burden</div>
          <div class="th-metric-bar">
            <div
              class="th-metric-bar-fill is-risk"
              :style="{
                width:
                  ((hoveredTract.health_burden_index ?? 0) > 100
                    ? 100
                    : (hoveredTract.health_burden_index ?? 0)) + '%',
              }"
            ></div>
          </div>
          <div class="th-metric-value">
            {{
              hoveredTract.health_burden_index != null
                ? hoveredTract.health_burden_index.toFixed(1)
                : 'N/A'
            }}
          </div>
        </div>

        <div class="th-metric-row">
          <div class="th-metric-label">Socioeconomic</div>
          <div class="th-metric-bar">
            <div
              class="th-metric-bar-fill is-risk"
              :style="{
                width:
                  ((hoveredTract.socioecon_index ?? 0) > 100
                    ? 100
                    : (hoveredTract.socioecon_index ?? 0)) + '%',
              }"
            ></div>
          </div>
          <div class="th-metric-value">
            {{
              hoveredTract.socioecon_index != null
                ? hoveredTract.socioecon_index.toFixed(1)
                : 'N/A'
            }}
          </div>
        </div>

        <div class="th-metric-row">
          <div class="th-metric-label">Vulnerability</div>
          <div class="th-metric-bar">
            <div
              class="th-metric-bar-fill is-risk"
              :style="{
                width:
                  ((hoveredTract.vulnerability ?? 0) > 100
                    ? 100
                    : (hoveredTract.vulnerability ?? 0)) + '%',
              }"
            ></div>
          </div>
          <div class="th-metric-value">
            {{
              hoveredTract.vulnerability != null
                ? hoveredTract.vulnerability.toFixed(1)
                : 'N/A'
            }}
          </div>
        </div>
      </div>

      <div class="th-footnote">
        Higher bars = higher index values.
        For health / socioecon / vulnerability, higher means higher burden.
      </div>
    </div>

    <div
      v-if="zoomLevel !== 'overview'"
      class="map-overlay radius-panel"
    >
      <div class="radius-header">
        <div class="radius-title">Reachability lens</div>
        <div class="radius-sub">
          {{ radiusCenterLabel }}
        </div>
      </div>
      <div class="radius-toggle">
        <button
          class="radius-toggle-btn"
          :class="{ active: radiusCenterMode === 'tract' }"
          @click="radiusCenterMode = 'tract'"
        >
          Center on tract
        </button>
        <button
          class="radius-toggle-btn"
          :class="{ active: radiusCenterMode === 'start' }"
          @click="radiusCenterMode = 'start'"
        >
          Center on start
        </button>
      </div>
      <div class="radius-slider-row">
        <span class="radius-slider-label">Radius</span>
        <input
          v-model.number="radiusKm"
          class="radius-slider"
          type="range"
          min="2"
          max="30"
          step="1"
        />
        <span class="radius-slider-value">
          {{ radiusKm.toFixed(0) }} km
        </span>
      </div>
      <div v-if="hasRadiusCenter" class="radius-metrics">
        <div class="radius-pill">
          {{ radiusFacilitiesCount }} medical facilities
        </div>
        <div class="radius-pill">
          {{ radiusLivingCount }} living resources
        </div>
        <div class="radius-pill">
          {{ radiusParksCount }} parks
        </div>
      </div>
      <div v-else class="radius-empty">
        Select a tract or choose a route start to activate the lens.
        <br />
        Zoom in further to plan a detailed daily route.
      </div>
    </div>

    <div
      v-if="selectedDestination && zoomLevel === 'detail'"
      class="map-overlay route-planner"
      :class="{ picking: pickingStart }"
    >
      <div class="rp-header">
        <div>
          <div class="rp-label">Route to</div>
          <div class="rp-dest">
            {{ selectedDestination.name || 'Selected location' }}
          </div>
          <div v-if="selectedDestination.address" class="rp-sub">
            {{ selectedDestination.address }}
          </div>
        </div>
        <button class="rp-close" @click="clearRoute">×</button>
      </div>

      <div class="rp-field">
        <label for="start">Starting point</label>
        <input
          id="start"
          v-model="startInput"
          type="text"
          placeholder="lon, lat e.g., -118.25, 34.05"
        />
        <div class="rp-actions">
          <button class="rp-btn" @click="setStartFromInput">
            Use coordinate input
          </button>
          <button class="rp-btn" @click="beginPickStart">
            Click on map
          </button>
          <button class="rp-btn" @click="useGeolocation">
            Use my location
          </button>
        </div>
      </div>

      <div v-if="routeStatus" class="rp-status">
        {{ routeStatus }}
      </div>

      <div v-if="distanceKm !== null" class="rp-meta">
        <div>Distance: {{ distanceKm }} km (straight line)</div>
        <div v-if="etaMin !== null">ETA (~car 50 km/h): {{ etaMin }} min</div>
      </div>

      <div class="daily-panel">
        <div class="daily-title">Daily planning (demo)</div>
        <p class="daily-text">
          Once a start is chosen we find the nearest care, living-resource, and park
          locations and draw straight-line connections from the start to each one.
        </p>

        <div v-if="dailyPlanStatus" class="daily-status">
          {{ dailyPlanStatus }}
        </div>

        <div
          v-if="dailyPlanStops.length"
          class="daily-stops"
        >
          <div
            v-for="(stop, index) in dailyPlanStops"
            :key="stop.id"
            class="daily-stop"
          >
            <span class="daily-stop-index">{{ index + 1 }}</span>
            <span class="daily-stop-label">
              {{ stop.label }}
              <span class="daily-stop-type">({{ stop.type }})</span>
            </span>
          </div>
          <div v-if="dailyPlanTotalKm !== null" class="daily-total">
            Approx. total distance: {{ dailyPlanTotalKm }} km (straight line)
          </div>
        </div>

        <div v-else class="daily-empty">
          Choose a starting point above to preview a sample daily route.
        </div>
      </div>
    </div>

  </div>
</template>



<style scoped>
.map-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
}

.map-container {
  position: absolute;
  inset: 0;
  border-radius: 10px;
  overflow: hidden;
}

.map-overlay {
  position: absolute;
  z-index: 10;
  background: rgba(255, 255, 255, 0.96);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
  border: 1px solid #e5e7eb;
  padding: 8px 10px;
  font-size: 11px;
}

.map-controls {
  top: 10px;
  left: 10px;
  max-width: 260px;
}

.control-title {
  font-weight: 600;
  margin-bottom: 4px;
}

.zoom-level-label {
  margin-bottom: 6px;
  font-size: 11px;
  color: #6b7280;
}

.zoom-level-label strong {
  color: #111827;
}

.mode-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 4px;
}

.mode-btn {
  border-radius: 999px;
  padding: 2px 8px;
  border: 1px solid #d1d5db;
  background: #ffffff;
  font-size: 11px;
  cursor: pointer;
}

.mode-btn.active {
  background: #111827;
  color: #ffffff;
  border-color: #111827;
}

.mode-btn:hover {
  background: #111827;
  color: #ffffff;
}

.control-subtext {
  margin-top: 2px;
  color: #4b5563;
}

.layer-toggles {
  margin-top: 6px;
  border-top: 1px solid #e5e7eb;
  padding-top: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.layer-toggles label {
  display: flex;
  align-items: center;
  gap: 4px;
}

.legend-note {
  margin-top: 4px;
  color: #6b7280;
}

.route-planner {
  top: 10px;
  right: 10px;
  min-width: 260px;
  max-width: 320px;
  border-left: 3px solid #0ea5e9;
}

.route-planner.picking {
  box-shadow: 0 10px 28px rgba(14, 165, 233, 0.25);
  border-color: #0369a1;
}

.rp-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.rp-label {
  text-transform: uppercase;
  font-size: 10px;
  letter-spacing: 0.4px;
  color: #6b7280;
}

.rp-dest {
  font-weight: 600;
}

.rp-sub {
  color: #6b7280;
}

.rp-close {
  border: none;
  background: #f3f4f6;
  border-radius: 999px;
  width: 22px;
  height: 22px;
  cursor: pointer;
  font-weight: 600;
}

.rp-field {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rp-field label {
  font-weight: 600;
}

.rp-field input {
  border: 1px solid #d1d5db;
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
}

.rp-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.rp-btn {
  border: 1px solid #d1d5db;
  background: #fff;
  border-radius: 999px;
  padding: 4px 8px;
  font-size: 11px;
  cursor: pointer;
}

.rp-btn:hover {
  background: #0ea5e9;
  border-color: #0ea5e9;
  color: #fff;
}

.rp-status {
  margin-top: 6px;
  color: #0f172a;
}

.rp-meta {
  margin-top: 4px;
  color: #111827;
  font-weight: 600;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.focus-panel {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px solid #e5e7eb;
}

.focus-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 11px;
  margin-bottom: 4px;
}

.focus-title {
  font-weight: 600;
  color: #111827;
}

.focus-value {
  font-variant-numeric: tabular-nums;
  color: #2563eb;
}

.focus-slider {
  width: 100%;
}

.focus-caption {
  margin-top: 2px;
  font-size: 11px;
  color: #6b7280;
  line-height: 1.3;
}

.radius-panel {
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%);
  max-width: 460px;
  width: calc(100% - 32px);
}

.radius-header {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.radius-title {
  font-size: 12px;
  font-weight: 600;
  color: #0f172a;
}

.radius-sub {
  font-size: 11px;
  color: #6b7280;
}

.radius-toggle {
  margin-top: 6px;
  display: inline-flex;
  border-radius: 999px;
  padding: 2px;
  background: #f3f4f6;
}

.radius-toggle-btn {
  border: none;
  background: transparent;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11px;
  cursor: pointer;
  color: #4b5563;
}

.radius-toggle-btn.active {
  background: #0ea5e9;
  color: #ffffff;
}

.radius-slider-row {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.radius-slider-label {
  font-size: 11px;
  color: #4b5563;
  flex-shrink: 0;
}

.radius-slider {
  flex: 1;
}

.radius-slider-value {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #111827;
  flex-shrink: 0;
}

.radius-metrics {
  margin-top: 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.radius-pill {
  padding: 3px 7px;
  border-radius: 999px;
  background: #eff6ff;
  border: 1px solid #dbeafe;
  font-size: 11px;
  color: #1d4ed8;
}

.radius-empty {
  margin-top: 6px;
  font-size: 11px;
  color: #6b7280;
}

.daily-panel {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid #e5e7eb;
}

.daily-title {
  font-size: 11px;
  font-weight: 600;
  color: #111827;
  margin-bottom: 2px;
}

.daily-text {
  font-size: 11px;
  color: #6b7280;
  margin-bottom: 6px;
}

.daily-status {
  font-size: 11px;
  color: #1d4ed8;
  margin-bottom: 4px;
}

.daily-stops {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.daily-stop {
  display: flex;
  align-items: center;
  font-size: 11px;
}

.daily-stop-index {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid #d1d5db;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-right: 6px;
  font-size: 10px;
  background: #f9fafb;
}

.daily-stop-label {
  flex: 1;
}

.daily-stop-type {
  margin-left: 4px;
  color: #6b7280;
}

.daily-total {
  margin-top: 6px;
  font-size: 11px;
  font-weight: 500;
  color: #111827;
}

.daily-empty {
  margin-top: 4px;
  font-size: 11px;
  color: #9ca3af;
}

/* Hovered tract summary card (top-right) */
.tract-hover-panel {
  top: 10px;
  right: 10px;
  width: 260px;
  max-width: 280px;
  font-size: 11px;
  pointer-events: none; /* 不挡住地图交互 */
}

.th-header {
  margin-bottom: 6px;
}

.th-tag {
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-size: 9px;
  color: #6b7280;
  margin-bottom: 2px;
}

.th-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.th-location {
  font-weight: 600;
  color: #111827;
}

.th-tract-id {
  font-size: 10px;
  color: #6b7280;
}

.th-main-metric {
  margin-bottom: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #eff6ff;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.th-main-label {
  font-size: 10px;
  color: #1d4ed8;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.th-main-value {
  font-size: 16px;
  font-weight: 700;
  color: #1d4ed8;
  font-variant-numeric: tabular-nums;
}

.th-metrics-grid {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 6px;
}

.th-metric-row {
  display: grid;
  grid-template-columns: 1fr 2.2fr auto;
  align-items: center;
  gap: 4px;
  font-size: 10px;
}

.th-metric-label {
  color: #4b5563;
}

.th-metric-bar {
  height: 6px;
  border-radius: 999px;
  background: #e5e7eb;
  overflow: hidden;
}

.th-metric-bar-fill {
  height: 100%;
  border-radius: 999px;
  opacity: 0.9;
}

.th-metric-bar-fill.is-good {
  background: #22c55e;
}

.th-metric-bar-fill.is-risk {
  background: #f97316;
}

.th-metric-value {
  font-variant-numeric: tabular-nums;
  color: #111827;
  font-size: 10px;
}

.th-footnote {
  font-size: 9px;
  color: #6b7280;
  line-height: 1.4;
}


</style>
