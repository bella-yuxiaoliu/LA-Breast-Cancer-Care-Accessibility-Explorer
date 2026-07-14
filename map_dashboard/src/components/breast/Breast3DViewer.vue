<template>
  <div ref="container" class="viewer-root"></div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import breastModelUrl from './femalebreast(3).glb?url'

const props = defineProps({
  tumorScale: { type: Number, default: 1.0 },
  tumorConfigs: { type: Array, default: () => [] }
})

const container = ref(null)

let scene, camera, renderer, controls
let breastModel = null
let tumorGroup = null
let animationFrameId = null

let breastRadius = 1.0
let breastLoaded = false
let breastBox = null
let glandBox = null
let glandMeshes = []

let nippleAnchors = { R: null, L: null }
let cmToUnits = 0.01

// ===== stage style =====
function getStageStyle (stageNumber) {
  const s = Number(stageNumber || 1)
  if (s === 1) {
    return { color: 0x16a34a, emissive: 0x16a34a, radiusFactor: 0.9 }
  }
  if (s === 2) {
    return { color: 0xf59e0b, emissive: 0xf59e0b, radiusFactor: 1.0 }
  }
  if (s === 3) {
    return { color: 0xf97316, emissive: 0xf97316, radiusFactor: 1.15 }
  }
  return { color: 0xdc2626, emissive: 0xdc2626, radiusFactor: 1.3 }
}

// ===== clock helpers =====
function parseClockString (s) {
  if (!s) return null
  const str = String(s).trim()
  if (/^\d+(\.\d+)?$/.test(str)) return parseFloat(str)
  const parts = str.split(':')
  const h = parseInt(parts[0], 10)
  const m = parts[1] ? parseInt(parts[1], 10) : 0
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return h + m / 60
}

function getClockNumber (cfg) {
  if (cfg.clock != null) return cfg.clock
  if (cfg.clockString != null) {
    const v = parseClockString(cfg.clockString)
    if (v != null) return v
  }
  return 3
}

function getSideGlandBox (side) {
  if (!glandBox || !nippleAnchors.L || !nippleAnchors.R) return glandBox
  const box = glandBox.clone()
  const midX = (nippleAnchors.L.x + nippleAnchors.R.x) / 2
  if (side === 'L') {
    box.max.x = midX
  } else {
    box.min.x = midX
  }
  return box
}

function computeTumorWorldPosition (cfg) {
  const side = (cfg.side || 'R').toUpperCase()
  const nipple = nippleAnchors[side]
  const nippleL = nippleAnchors.L
  const nippleR = nippleAnchors.R
  if (!nipple || !nippleL || !nippleR) return null

  const clockNumber = getClockNumber(cfg)
  const distanceCm = cfg.distanceCm ?? 3
  const depthCm = cfg.depthCm ?? 1.5

  const nippleLineDir = nippleR.clone().sub(nippleL).normalize()
  const sideSign = side === 'R' ? 1 : -1
  const lateralAxis = nippleLineDir.clone().multiplyScalar(sideSign).normalize()

  const sideBox = getSideGlandBox(side)
  let glandCenter
  if (sideBox) {
    glandCenter = sideBox.getCenter(new THREE.Vector3())
  } else {
    glandCenter = nippleL.clone().add(nippleR).multiplyScalar(0.5)
  }

  const nippleToGland = glandCenter.clone().sub(nipple)
  const projOnLat = lateralAxis
    .clone()
    .multiplyScalar(nippleToGland.dot(lateralAxis))

  let depthAxis = nippleToGland.clone().sub(projOnLat).normalize()
  if (!isFinite(depthAxis.lengthSq()) || depthAxis.lengthSq() < 1e-6) {
    depthAxis.set(0, 0, 1)
    if (Math.abs(depthAxis.dot(lateralAxis)) > 0.8) {
      depthAxis.set(0, 1, 0)
    }
    depthAxis
      .sub(lateralAxis.clone().multiplyScalar(depthAxis.dot(lateralAxis)))
      .normalize()
  }

  let upAxis = new THREE.Vector3()
    .crossVectors(depthAxis, lateralAxis)
    .normalize()
  const globalUp = new THREE.Vector3(0, 1, 0)
  if (upAxis.dot(globalUp) < 0) upAxis.multiplyScalar(-1)

  const degFrom3 = (3 - clockNumber) * 30
  const angle = THREE.MathUtils.degToRad(degFrom3)

  const radialDir = new THREE.Vector3()
    .addScaledVector(lateralAxis, Math.cos(angle))
    .addScaledVector(upAxis, Math.sin(angle))
    .normalize()

  const rUnits = distanceCm * cmToUnits
  let dUnits = depthCm * cmToUnits

  if (sideBox) {
    const depthSize = sideBox.max.clone().sub(sideBox.min).length()
    const maxDepth = depthSize * 0.4
    dUnits = Math.min(dUnits, maxDepth)
  }

  const pos = nipple
    .clone()
    .addScaledVector(radialDir, rUnits)
    .addScaledVector(depthAxis, dUnits)

  if (sideBox) {
    pos.x = THREE.MathUtils.clamp(pos.x, sideBox.min.x, sideBox.max.x)
    pos.y = THREE.MathUtils.clamp(pos.y, sideBox.min.y, sideBox.max.y)
    pos.z = THREE.MathUtils.clamp(pos.z, sideBox.min.z, sideBox.max.z)
  }

  return pos
}

// ===== disposal helpers =====
function disposeMaterial (material) {
  if (!material) return
  if (Array.isArray(material)) {
    material.forEach(disposeMaterial)
    return
  }
  Object.values(material).forEach(value => {
    if (value && typeof value.dispose === 'function') value.dispose()
  })
  material.dispose()
}

function disposeObject3D (obj) {
  if (!obj) return
  obj.traverse(child => {
    if (child.isMesh) {
      if (child.geometry) child.geometry.dispose()
      disposeMaterial(child.material)
    }
  })
}

// ===== mesh building =====
function buildTumorMeshFromConfig (cfg, baseRadius) {
  const pos = computeTumorWorldPosition(cfg)
  if (!pos) return null

  const stageStyle = getStageStyle(cfg.stage)
  const tumorRadius = baseRadius * stageStyle.radiusFactor

  let geometry
  const pts = cfg.shapePoints
  if (pts && Array.isArray(pts) && pts.length >= 3) {
    const shape = new THREE.Shape()
    shape.moveTo(pts[0].x * tumorRadius, pts[0].y * tumorRadius)
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x * tumorRadius, pts[i].y * tumorRadius)
    }
    shape.autoClose = true

    const extrudeDepth = tumorRadius * 1.0
    const extrudeSettings = {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness: extrudeDepth * 0.2,
      bevelSize: tumorRadius * 0.15,
      bevelOffset: 0,
      bevelSegments: 3,
      steps: 3,
      curveSegments: 20
    }

    geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings)
    geometry.center()
    geometry.computeVertexNormals()
  } else {
    geometry = new THREE.SphereGeometry(tumorRadius, 24, 24)
  }

  const posAttr = geometry.attributes.position
  const normalAttr = geometry.attributes.normal
  const vertCount = posAttr.count

  const roughness = cfg.roughness != null ? cfg.roughness : 0.25
  const maxOffset = tumorRadius * 0.18 * roughness

  for (let i = 0; i < vertCount; i++) {
    const nx = normalAttr.getX(i)
    const ny = normalAttr.getY(i)
    const nz = normalAttr.getZ(i)
    const rand =
      (Math.sin(i * 12.9898 + tumorRadius * 78.233) * 43758.5453) % 1
    const offset = (rand - 0.5) * 2 * maxOffset
    const px = posAttr.getX(i) + nx * offset
    const py = posAttr.getY(i) + ny * offset
    const pz = posAttr.getZ(i) + nz * offset
    posAttr.setXYZ(i, px, py, pz)
  }
  posAttr.needsUpdate = true
  geometry.computeVertexNormals()

  const material = new THREE.MeshPhongMaterial({
    color: stageStyle.color,
    emissive: stageStyle.emissive,
    emissiveIntensity: 0.8,
    transparent: true,
    opacity: 0.98,
    shininess: 110,
    depthWrite: false
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.copy(pos)
  mesh.renderOrder = 999
  return mesh
}

// ===== scene init =====
function initScene () {
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xffffff)

  const width = container.value.clientWidth
  const height = container.value.clientHeight

  camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 1000)
  camera.position.set(0, 0, 5)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(width, height)
  renderer.setPixelRatio(window.devicePixelRatio || 1)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  container.value.appendChild(renderer.domElement)

  const ambient = new THREE.AmbientLight(0xffffff, 0.6)
  scene.add(ambient)

  const dirLight = new THREE.DirectionalLight(0xffffff, 0.9)
  dirLight.position.set(4, 6, 8)
  dirLight.castShadow = true
  dirLight.shadow.mapSize.set(2048, 2048)
  scene.add(dirLight)

  const hemi = new THREE.HemisphereLight(0xfff5f0, 0x666666, 0.4)
  hemi.position.set(0, 4, 0)
  scene.add(hemi)

  const groundGeo = new THREE.PlaneGeometry(8, 8)
  const groundMat = new THREE.MeshPhongMaterial({ color: 0xf0f0f0 })
  const ground = new THREE.Mesh(groundGeo, groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -2
  ground.receiveShadow = true
  scene.add(ground)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.autoRotate = true
  controls.autoRotateSpeed = 0.6
  controls.target.set(0, 0, 0)

  window.addEventListener('resize', onWindowResize)

  loadBreastModel()
  animate()
}

function loadBreastModel () {
  const loader = new GLTFLoader()
  loader.load(
    breastModelUrl,
    gltf => {
      breastModel = gltf.scene
      breastModel.scale.set(1.5, 1.5, 1.5)

      glandMeshes = []

      breastModel.traverse(child => {
        if (!child.isMesh) return
        child.castShadow = true
               child.receiveShadow = true

        if (child.material) {
          child.material = child.material.clone()
          child.material.transparent = true
          child.material.opacity = 0.42
          child.material.depthWrite = false
          child.material.side = THREE.DoubleSide
          child.material.shininess = 100
          child.material.specular = new THREE.Color(0xffffff)
          child.material.color = new THREE.Color(0xffc7b0)
        }

        const n = (child.name || '').toLowerCase()
        if (n.includes('glands') || n.includes('ducts')) {
          glandMeshes.push(child)
        }
      })

      const rawBox = new THREE.Box3().setFromObject(breastModel)
      const rawSize = rawBox.getSize(new THREE.Vector3())
      const rawCenter = rawBox.getCenter(new THREE.Vector3())
      breastRadius = Math.max(rawSize.x, rawSize.y, rawSize.z) / 2

      breastModel.position.sub(rawCenter)
      scene.add(breastModel)

      breastBox = new THREE.Box3().setFromObject(breastModel)

      if (glandMeshes.length > 0) {
        const box = new THREE.Box3()
        glandMeshes.forEach((m, idx) => {
          const b = new THREE.Box3().setFromObject(m)
          if (idx === 0) box.copy(b)
          else box.union(b)
        })
        glandBox = box
      } else {
        glandBox = breastBox
      }

      if (glandBox) {
        const glandDepth = glandBox.max.z - glandBox.min.z
        const assumedThicknessCm = 6
        cmToUnits = glandDepth / assumedThicknessCm
      } else {
        cmToUnits = breastRadius / 12
      }

      computeNippleAnchors()

      breastLoaded = true

      const dist = breastRadius * 3.0
      camera.position.set(0, 0, dist)
      camera.near = breastRadius / 100
      camera.far = breastRadius * 20
      camera.updateProjectionMatrix()
      controls.target.set(0, 0, 0)
      controls.update()

      createTumorsFromConfigs()
    },
    undefined,
    err => {
      console.error('Failed to load breast glb:', err)
    }
  )
}

function computeNippleAnchors () {
  if (!breastModel) return
  let nippleL = breastModel.getObjectByName('Nipple_L')
  let nippleR = breastModel.getObjectByName('Nipple_R')

  if (!nippleL || !nippleR) {
    const candidates = []
    breastModel.traverse(obj => {
      if (!obj.name) return
      const n = obj.name.toLowerCase()
      if (n.includes('nipple')) candidates.push(obj)
    })

    if (candidates.length >= 1 && !nippleL) nippleL = candidates[0]
    if (candidates.length >= 2 && !nippleR) {
      candidates.sort(
        (a, b) =>
          a.getWorldPosition(new THREE.Vector3()).x -
          b.getWorldPosition(new THREE.Vector3()).x
      )
      nippleL = nippleL || candidates[0]
      nippleR = nippleR || candidates[candidates.length - 1]
    }
  }

  nippleAnchors = { L: null, R: null }
  if (nippleL) {
    nippleAnchors.L = new THREE.Vector3()
    nippleL.getWorldPosition(nippleAnchors.L)
  }
  if (nippleR) {
    nippleAnchors.R = new THREE.Vector3()
    nippleR.getWorldPosition(nippleAnchors.R)
  }
}

function createTumorsFromConfigs () {
  if (!scene || !breastLoaded) return

  if (tumorGroup) {
    scene.remove(tumorGroup)
    disposeObject3D(tumorGroup)
  }
  tumorGroup = new THREE.Group()

  if (!props.tumorConfigs || props.tumorConfigs.length === 0) {
    scene.add(tumorGroup)
    return
  }

  const baseRadius = breastRadius * 0.02 * props.tumorScale

  props.tumorConfigs.forEach(cfg => {
    const mesh = buildTumorMeshFromConfig(cfg, baseRadius)
    if (mesh) tumorGroup.add(mesh)
  })

  scene.add(tumorGroup)
}

// ===== misc =====
function onWindowResize () {
  if (!container.value || !camera || !renderer) return
  const width = container.value.clientWidth
  const height = container.value.clientHeight
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
}

function animate () {
  animationFrameId = requestAnimationFrame(animate)
  if (!scene || !camera || !renderer) return
  if (controls) controls.update()
  renderer.render(scene, camera)
}

onMounted(() => {
  if (!container.value) return
  initScene()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onWindowResize)

  if (animationFrameId != null) {
    cancelAnimationFrame(animationFrameId)
    animationFrameId = null
  }

  if (tumorGroup) disposeObject3D(tumorGroup)
  if (breastModel) disposeObject3D(breastModel)

  if (controls) controls.dispose()

  if (renderer) {
    renderer.dispose()
    if (renderer.domElement && renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement)
    }
  }

  renderer = null
  scene = null
  camera = null
  controls = null
  breastModel = null
  tumorGroup = null
})

watch(
  () => props.tumorScale,
  () => {
    createTumorsFromConfigs()
  }
)

watch(
  () => props.tumorConfigs,
  () => {
    createTumorsFromConfigs()
  },
  { deep: true }
)
</script>

<style scoped>
.viewer-root {
  width: 100%;
  height: 100%;
  background: #ffffff;
}
</style>
