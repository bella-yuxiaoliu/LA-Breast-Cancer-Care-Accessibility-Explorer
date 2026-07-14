<script setup lang="ts">
import { ref, computed } from 'vue';

// ✅ Use ValidationScreening.vue here
import ValidationScreening from './ValidationScreening.vue';
import ValidationMortality from './ValidationMortality.vue';
import ValidationIncidence from './ValidationIncidence.vue';

type SubTab = 'screening' | 'mortality' | 'incidence';

const activeSub = ref<SubTab>('screening');

const subtitle = computed(() => {
  if (activeSub.value === 'screening') {
    return 'Tract-level validation with screening rate';
  }
  if (activeSub.value === 'mortality') {
    return 'Regional validation with breast cancer mortality';
  }
  return 'Zone-level validation with incidence (optional)';
});
</script>

<template>
  <section class="validation-panel">
    <h2>Accessibility Index – Validation</h2>
    <p class="panel-intro">
      Use observed screening, mortality, and (optionally) incidence outcomes to
      validate the directional relationship of the Accessibility Index (AI).
    </p>
    <p class="panel-intro secondary">
      {{ subtitle }}
    </p>

    <div class="subtabs">
      <button
        class="subtab-btn"
        :class="{ active: activeSub === 'screening' }"
        @click="activeSub = 'screening'"
      >
        Screening (tract)
      </button>
      <button
        class="subtab-btn"
        :class="{ active: activeSub === 'mortality' }"
        @click="activeSub = 'mortality'"
      >
        Mortality (region)
      </button>
      <button
        class="subtab-btn"
        :class="{ active: activeSub === 'incidence' }"
        @click="activeSub = 'incidence'"
      >
        Incidence (zone, optional)
      </button>
    </div>

    <div class="subpanel">
      <ValidationScreening v-if="activeSub === 'screening'" />
      <ValidationMortality v-else-if="activeSub === 'mortality'" />
      <ValidationIncidence v-else />
    </div>
  </section>
</template>

<style scoped>
.validation-panel {
  display: flex;
  flex-direction: column;
}

.secondary {
  margin-top: -4px;
  color: #6b7280;
  font-size: 12px;
}

.subtabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.subtab-btn {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid #d1d5db;
  background: #f9fafb;
  font-size: 12px;
  cursor: pointer;
}

.subtab-btn.active {
  background: #111827;
  color: #ffffff;
  border-color: #111827;
}

.subpanel {
  margin-top: 4px;
}
</style>
