<script setup lang="ts">
import { ref } from 'vue';
import AccessibilityMap from './components/AccessibilityMap.vue';
import SupportFlower from './components/SupportFlower.vue';
import TractDetailPanel from './components/TractDetailPanel.vue';
import ValidationPanel from './components/ValidationPanel.vue';
import PatientResources from './components/PatientResources.vue';
import FacilitiesExplorer from './components/FacilitiesExplorer.vue';
import Breast3DTab from './components/breast/Breast3DTab.vue';

type TabKey =
  | 'map'
  | 'validation'
  | 'patient'
  | 'facilities'
  | 'breast3d'
  | 'about';

const activeTab = ref<TabKey>('map');
const selectedTract = ref<string | null>(null);

const handleTractSelected = (id: string | null) => {
  selectedTract.value = id;
};
</script>

<template>
  <div class="app-root">
    <header class="app-header">
      <div>
        <h1 class="app-title">
          Breast Cancer Care Accessibility Explorer – LA County
        </h1>
        <p class="app-subtitle">
          Multi-layer accessibility map + Support Flower + validation views
        </p>
      </div>

      <nav class="tab-nav">
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'map' }"
          @click="activeTab = 'map'"
        >
          Accessibility Map
        </button>
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'validation' }"
          @click="activeTab = 'validation'"
        >
          Index Validation
        </button>
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'patient' }"
          @click="activeTab = 'patient'"
        >
          Patient Resources
        </button>
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'facilities' }"
          @click="activeTab = 'facilities'"
        >
          Facilities Explorer
        </button>
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'breast3d' }"
          @click="activeTab = 'breast3d'"
        >
          3D Viewer
        </button>
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'about' }"
          @click="activeTab = 'about'"
        >
          About
        </button>
      </nav>
    </header>

    <!-- Map + right-side panel -->
    <section v-if="activeTab === 'map'" class="main-layout">
      <div class="map-panel">
        <AccessibilityMap
          :selected-tract="selectedTract"
          @tract-selected="handleTractSelected"
        />
      </div>
      <aside class="side-panel">
        <SupportFlower :selected-tract="selectedTract" />
        <TractDetailPanel :selected-tract="selectedTract" />
      </aside>
    </section>

    <!-- Validation (multi-tab) -->
    <section v-else-if="activeTab === 'validation'" class="single-panel">
      <ValidationPanel />
    </section>

    <!-- Patient resources -->
    <section v-else-if="activeTab === 'patient'" class="single-panel">
      <PatientResources :selected-tract="selectedTract" />
    </section>

    <!-- Facilities explorer -->
    <section v-else-if="activeTab === 'facilities'" class="single-panel">
      <FacilitiesExplorer />
    </section>

    <!-- 3D viewer -->
    <section v-else-if="activeTab === 'breast3d'" class="single-panel">
      <Breast3DTab />
    </section>

    <!-- About -->
    <section v-else class="single-panel">
      <h2>Project Notes</h2>
      <p class="panel-intro">
        This project combines CalEnviroScreen 4.0, LA County census tracts, and
        multiple medical and living resource datasets to build an
        environment–medical–living support visualization for breast cancer care.
      </p>
      <ul>
        <li>
          Left: multi-layer accessibility map (environment, vulnerability,
          health burden, socioeconomic stress, composite accessibility).
        </li>
        <li>
          Right: Support Flower summarizing six dimensions with environment /
          socioeconomic / nearby resources details.
        </li>
        <li>
          Validation: relate Accessibility Index (AI) to real screening,
          mortality, and future incidence.
        </li>
        <li>
          Patient resources: patient-centric nearby high-BCSS medical options
          for the selected tract.
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.app-root {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f3f4f6;
}

.app-header {
  padding: 12px 20px;
  border-bottom: 1px solid #e5e7eb;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.app-title {
  font-size: 18px;
  font-weight: 600;
  margin: 0;
}

.app-subtitle {
  margin: 0;
  font-size: 13px;
  color: #6b7280;
}

.tab-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.tab-btn {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid #d1d5db;
  background: #ffffff;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab-btn.active {
  background: #111827;
  color: #ffffff;
  border-color: #111827;
}

.tab-btn:hover {
  background: #111827;
  color: #ffffff;
}

.main-layout {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 2.1fr) minmax(340px, 1fr);
  gap: 12px;
  padding: 12px;
  box-sizing: border-box;
}

.map-panel {
  position: relative;
  min-height: 620px;
}

.side-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 12px;
}

.single-panel {
  padding: 16px 20px;
  margin: 12px;
  background: #ffffff;
  border-radius: 10px;
  border: 1px solid #e5e7eb;
}

.panel-intro {
  font-size: 13px;
  color: #4b5563;
  margin-top: 4px;
  margin-bottom: 12px;
  max-width: 720px;
}
</style>
