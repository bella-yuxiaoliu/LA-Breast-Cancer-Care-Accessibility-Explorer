<template>
  <div class="breast3d-root">
    <!-- LEFT: controls -->
    <section class="left-panel">
      <h2 class="panel-title">Breast Cancer 3D Dashboard</h2>
      <p class="panel-subtitle">
        Placeholder for filters such as country, age, sex, income, etc.
      </p>

      <div class="block">
        <h3 class="block-title">Demo Controls</h3>
        <label class="block-label">
          Tumor size scale (overall):
          <input
            v-model.number="tumorScale"
            type="range"
            min="0.6"
            max="2.0"
            step="0.1"
          />
          <span class="hint">{{ tumorScale.toFixed(1) }}×</span>
        </label>
      </div>

      <div class="block">
        <h3 class="block-title">Clock-position tumors</h3>
        <p class="hint">
          Each row is one tumor, e.g., Right breast 5:30, 3cm from nipple,
          depth 1.5cm. Optionally upload a binary mask (bright = tumor) to
          generate a custom shape.
        </p>

        <div
          v-for="(cfg, idx) in tumorConfigs"
          :key="idx"
          class="tumor-card"
        >
          <div class="tumor-card-header">
            <strong>Tumor {{ idx + 1 }}</strong>
            <button
              v-if="tumorConfigs.length > 1"
              type="button"
              class="link-button danger"
              @click="removeTumor(idx)"
            >
              Remove
            </button>
          </div>

          <div class="field-row">
            <label>
              Side:
              <select v-model="cfg.side">
                <option value="L">Left (L)</option>
                <option value="R">Right (R)</option>
              </select>
            </label>

            <label>
              Clock:
              <input
                v-model="cfg.clockString"
                type="text"
                placeholder="5:30"
              />
            </label>
          </div>

          <div class="field-row">
            <label>
              Distance from nipple (cm):
              <input
                v-model.number="cfg.distanceCm"
                type="number"
                min="0"
                step="0.1"
              />
            </label>
            <label>
              Depth (cm):
              <input
                v-model.number="cfg.depthCm"
                type="number"
                min="0"
                step="0.1"
              />
            </label>
          </div>

          <div class="field-row">
            <label>
              Stage:
              <select v-model.number="cfg.stage">
                <option :value="1">I</option>
                <option :value="2">II</option>
                <option :value="3">III</option>
                <option :value="4">IV</option>
              </select>
            </label>

            <label>
              Roughness:
              <input
                v-model.number="cfg.roughness"
                type="range"
                min="0"
                max="0.6"
                step="0.05"
              />
            </label>
          </div>

          <label class="block-label">
            Upload tumor mask (optional):
            <input
              type="file"
              accept="image/*"
              @change="onMaskChange(idx, $event)"
            />
            <span class="hint">
              {{ cfg.maskFileName || 'No mask uploaded; default sphere used.' }}
            </span>
          </label>

          <label class="block-label">
            Notes / label (optional):
            <input
              v-model="cfg.label"
              type="text"
              placeholder="RT 5:30 3cm depth 1.5cm"
            />
          </label>
        </div>

        <button type="button" class="primary-button" @click="addTumor">
          + Add tumor
        </button>
      </div>
    </section>

    <!-- MIDDLE: 3D viewer -->
    <section class="center-panel">
      <Breast3DViewer
        :tumor-scale="tumorScale"
        :tumor-configs="tumorConfigs"
      />
    </section>

    <!-- RIGHT: stage timeline + summary -->
    <section class="right-panel">
      <h3 class="block-title">Tumor stage timeline</h3>
      <p class="hint">
        Stages here are purely illustrative and not clinical guidance.
      </p>

      <div class="timeline">
        <div
          v-for="s in stageOptions"
          :key="s.value"
          class="timeline-step"
          :class="{ active: s.value <= highestStage }"
        >
          <div
            class="timeline-dot"
            :style="{ backgroundColor: s.color }"
          ></div>
          <div class="timeline-label">
            Stage {{ s.value }}
            <span class="timeline-sub">{{ s.short }}</span>
          </div>
        </div>
      </div>

      <div v-if="highestStage === 0" class="block">
        <p class="hint">
          No tumors entered yet. Add one on the left to see stage summary and
          suggested plans.
        </p>
      </div>

      <div v-else class="block">
        <h3 class="block-title">Current overall stage (simulated)</h3>
        <p class="stage-chip" :style="{ borderColor: currentStageInfo.color }">
          Stage {{ currentStageInfo.value }} – {{ currentStageInfo.short }}
        </p>
        <p class="stage-desc">
          {{ currentStageInfo.desc }}
        </p>

        <h4 class="block-subtitle">Example treatment focus</h4>
        <ul class="plan-list">
          <li v-for="(item, i) in currentStageInfo.plan" :key="i">
            {{ item }}
          </li>
        </ul>
      </div>

      <!-- one hidden canvas for mask processing -->
      <canvas
        ref="maskCanvas"
        width="128"
        height="128"
        style="display: none;"
      ></canvas>
    </section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Breast3DViewer from './Breast3DViewer.vue'

// ======== state ========
const tumorScale = ref(1.0)

const tumorConfigs = ref([
  {
    side: 'R',
    clockString: '5:30',
    distanceCm: 3,
    depthCm: 1.5,
    stage: 1,
    label: 'RT 5:30 3cm depth 1.5cm',
    shapePoints: null,
    roughness: 0.25,
    sizeCm: 2,
    thicknessCm: 1.0,
    maskFileName: ''
  }
])

const maskCanvas = ref(null)

// ======== stage meta & summary ========

const stageOptions = [
  {
    value: 1,
    short: 'Localized',
    color: '#16a34a',
    desc: 'Small, localized tumor; usually no lymph node involvement.',
    plan: [
      'Discuss breast-conserving surgery vs. mastectomy.',
      'Consider sentinel lymph node biopsy.',
      'Post-operative radiotherapy depending on surgery type.',
      'Lifestyle counselling and survivorship planning.'
    ]
  },
  {
    value: 2,
    short: 'Early regional',
    color: '#f59e0b',
    desc: 'Larger tumor and/or limited regional lymph node involvement.',
    plan: [
      'Surgery with wider margins and lymph node assessment.',
      'Adjuvant chemotherapy and/or endocrine therapy as indicated.',
      'Radiotherapy covering breast/chest wall ± regional nodes.'
    ]
  },
  {
    value: 3,
    short: 'Locally advanced',
    color: '#f97316',
    desc: 'Tumor extends to chest wall/skin or extensive nodal disease.',
    plan: [
      'Neoadjuvant systemic therapy to shrink the tumor.',
      'Multidisciplinary tumor board discussion.',
      'Comprehensive radiotherapy and long-term systemic therapy.'
    ]
  },
  {
    value: 4,
    short: 'Metastatic',
    color: '#dc2626',
    desc: 'Disease has spread beyond breast and regional nodes.',
    plan: [
      'Focus on systemic control and quality-of-life.',
      'Targeted / endocrine / chemo-immunotherapy based on subtype.',
      'Palliative radiotherapy or surgery for symptom relief.',
      'Psychosocial and supportive-care planning.'
    ]
  }
]

const highestStage = computed(() => {
  if (!tumorConfigs.value.length) return 0
  return tumorConfigs.value.reduce(
    (max, t) => Math.max(max, Number(t.stage || 0)),
    0
  )
})

const currentStageInfo = computed(() => {
  const s = stageOptions.find(x => x.value === highestStage.value)
  return (
    s || {
      value: 0,
      short: 'N/A',
      color: '#6b7280',
      desc: 'No tumor specified yet.',
      plan: []
    }
  )
})

// ======== actions ========

const addTumor = () => {
  tumorConfigs.value.push({
    side: 'R',
    clockString: '3:00',
    distanceCm: 2,
    depthCm: 1,
    stage: 1,
    label: '',
    shapePoints: null,
    roughness: 0.25,
    sizeCm: 2,
    thicknessCm: 1.0,
    maskFileName: ''
  })
}

const removeTumor = index => {
  if (tumorConfigs.value.length <= 1) return
  tumorConfigs.value.splice(index, 1)
}

/**
 * Read mask image, threshold bright pixels, generate a simple
 * radial outline in normalized coords [-0.5, 0.5].
 */
const onMaskChange = (idx, event) => {
  const files = event.target.files
  if (!files || !files[0]) {
    tumorConfigs.value[idx].shapePoints = null
    tumorConfigs.value[idx].maskFileName = ''
    return
  }

  const file = files[0]
  tumorConfigs.value[idx].maskFileName = file.name

  const canvas = maskCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const img = new Image()
  const reader = new FileReader()

  reader.onload = e => {
    img.onload = () => {
      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)

      const scale = Math.min(w / img.width, h / img.height)
      const drawW = img.width * scale
      const drawH = img.height * scale
      const dx = (w - drawW) / 2
      const dy = (h - drawH) / 2
      ctx.drawImage(img, dx, dy, drawW, drawH)

      const imageData = ctx.getImageData(0, 0, w, h)
      const data = imageData.data

      const maskPoints = []
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx4 = (y * w + x) * 4
          const r = data[idx4]
          const g = data[idx4 + 1]
          const b = data[idx4 + 2]
          const v = (r + g + b) / 3
          if (v > 200) {
            maskPoints.push({ x, y })
          }
        }
      }

      if (!maskPoints.length) {
        tumorConfigs.value[idx].shapePoints = null
        return
      }

      const cx = w / 2
      const cy = h / 2
      const outline = []
      const steps = 48

      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2
        const dirX = Math.cos(ang)
        const dirY = Math.sin(ang)
        let bestDot = 0
        let best = null

        for (const p of maskPoints) {
          const vx = p.x - cx
          const vy = p.y - cy
          const dot = vx * dirX + vy * dirY
          if (dot > bestDot) {
            bestDot = dot
            best = p
          }
        }

        if (best) {
          const nx = (best.x - cx) / w
          const ny = (best.y - cy) / h
          outline.push({ x: nx, y: ny })
        }
      }

      tumorConfigs.value[idx].shapePoints = outline
    }

    img.src = e.target.result
  }

  reader.readAsDataURL(file)
}
</script>

<style scoped>
.breast3d-root {
  display: grid;
  grid-template-columns: 340px minmax(0, 1.4fr) 320px;
  gap: 12px;
  height: calc(100vh - 140px);
  min-height: 620px;
}

.left-panel,
.right-panel {
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid #e5e7eb;
  background: #fafafa;
  overflow-y: auto;
}

.center-panel {
  border-radius: 10px;
  border: 1px solid #e5e7eb;
  background: #ffffff;
  overflow: hidden;
}

.panel-title {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 600;
}

.panel-subtitle {
  margin: 0 0 8px;
  font-size: 13px;
  color: #6b7280;
}

.block {
  margin-top: 12px;
}

.block-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
}

.block-subtitle {
  margin: 6px 0 4px;
  font-size: 14px;
}

.block-label {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
}

.block-label input[type='text'],
.block-label input[type='number'],
.block-label select {
  width: 100%;
  box-sizing: border-box;
}

.hint {
  font-size: 12px;
  color: #6b7280;
}

.tumor-card {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #ffffff;
  box-shadow: 0 0 0 1px #e5e7eb;
}

.tumor-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.field-row {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
}

.field-row label {
  flex: 1;
  font-size: 13px;
}

.primary-button {
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: 4px;
  border: none;
  background: #111827;
  color: #ffffff;
  font-size: 13px;
  cursor: pointer;
}

.primary-button:hover {
  background: #1f2937;
}

.link-button {
  border: none;
  background: none;
  padding: 0;
  font-size: 12px;
  cursor: pointer;
  color: #2563eb;
}

.link-button.danger {
  color: #dc2626;
}

.timeline {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 8px 0 12px;
}

.timeline-step {
  display: flex;
  align-items: center;
  gap: 8px;
  opacity: 0.45;
  transition: opacity 0.15s ease;
}

.timeline-step.active {
  opacity: 1;
}

.timeline-dot {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.04);
}

.timeline-label {
  font-size: 13px;
}

.timeline-sub {
  margin-left: 4px;
  font-size: 12px;
  color: #6b7280;
}

.stage-chip {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 12px;
  border: 1px solid #6b7280;
}

.stage-desc {
  font-size: 13px;
  color: #4b5563;
  margin-top: 6px;
}

.plan-list {
  padding-left: 18px;
  margin: 4px 0 0;
  font-size: 13px;
}
</style>
