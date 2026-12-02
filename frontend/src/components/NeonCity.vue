<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// 霓虹智慧城市：五栋地标建筑对应五个功能入口。
// 鼠标拖拽环绕城市，悬停建筑亮出名称，点击进入对应页面；纯程序化建模，无外部模型文件。
const container = ref<HTMLDivElement | null>(null);
const tipText = ref('');
const tipVisible = ref(false);
const tipX = ref(0);
const tipY = ref(0);
const failed = ref(false);

const router = useRouter();

type LandmarkSpec = {
  label: string;
  route: string;
  color: number;
  angle: number;
  radius: number;
  build: () => THREE.Group;
};

const landmarks: LandmarkSpec[] = [
  { label: '课程管理', route: '/courses', color: 0x19e0c0, angle: -2.55, radius: 6.8, build: buildCoursesTower },
  { label: '新建课程', route: '/courses', color: 0x35e07a, angle: -1.35, radius: 7.6, build: buildCreateTower },
  { label: '资料管理', route: '/documents', color: 0x2f8bff, angle: -0.15, radius: 6.4, build: buildDocumentsArchive },
  { label: '课程问答', route: '/chat', color: 0x35c3f5, angle: 1.05, radius: 7.4, build: buildChatTower },
  { label: '检索调试', route: '/retrieval', color: 0x9b4dff, angle: 2.25, radius: 6.9, build: buildRetrievalRadar },
];

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let controls: OrbitControls | null = null;
let resizeObserver: ResizeObserver | null = null;
let frameId = 0;
let disposed = false;
const updaters: ((time: number) => void)[] = [];
const hitMeshes: THREE.Mesh[] = [];
const cityGroups: THREE.Group[] = [];
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2(-2, -2);
let hoveredGroup: THREE.Group | null = null;
let pointerDownAt: { x: number; y: number } | null = null;

function edgeGlow(geometry: THREE.BufferGeometry, color: number): THREE.LineSegments {
  return new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: .85 }),
  );
}

function darkBody(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x04060e, emissive: color, emissiveIntensity: .12, roughness: .45, metalness: .55 });
}

function neonBox(w: number, h: number, d: number, color: number): THREE.Mesh {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geometry, darkBody(color));
  mesh.add(edgeGlow(geometry, color));
  return mesh;
}

function landmarkGroup(spec: LandmarkSpec): THREE.Group {
  const group = new THREE.Group();
  group.userData = { label: spec.label, route: spec.route, color: spec.color };
  const x = Math.sin(spec.angle) * spec.radius;
  const z = Math.cos(spec.angle) * spec.radius;
  group.position.set(x, 0, z);
  group.add(spec.build());
  scene?.add(group);
  cityGroups.push(group);
  return group;
}

function addHitBox(group: THREE.Group) {
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const hit = new THREE.Mesh(
    new THREE.BoxGeometry(size.x + .5, size.y + .5, size.z + .5),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hit.position.copy(center);
  hit.userData = group.userData;
  group.add(hit);
  hitMeshes.push(hit);
}

function buildCoursesTower(): THREE.Group {
  const group = new THREE.Group();
  const tower = neonBox(2.2, 6, 2.2, 0x19e0c0);
  tower.position.y = 3;
  group.add(tower);
  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(.05, .05, 2.2, 8),
    darkBody(0x19e0c0),
  );
  antenna.position.y = 7.1;
  group.add(antenna);
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(.16, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0x19e0c0, emissive: 0x19e0c0, emissiveIntensity: 1.4 }),
  );
  beacon.position.y = 8.2;
  group.add(beacon);
  updaters.push(time => {
    (beacon.material as THREE.MeshStandardMaterial).emissiveIntensity = 1 + Math.sin(time * .005) * .8;
  });
  return group;
}

function buildCreateTower(): THREE.Group {
  const group = new THREE.Group();
  const base = neonBox(2.6, 4.4, 2.6, 0x35e07a);
  base.position.y = 2.2;
  group.add(base);
  const plusMaterial = new THREE.MeshStandardMaterial({ color: 0x35e07a, emissive: 0x35e07a, emissiveIntensity: 1.2 });
  const horizontal = new THREE.Mesh(new THREE.BoxGeometry(1.5, .26, .26), plusMaterial);
  const vertical = new THREE.Mesh(new THREE.BoxGeometry(.26, 1.5, .26), plusMaterial);
  const plus = new THREE.Group();
  plus.add(horizontal, vertical);
  plus.position.y = 5.9;
  group.add(plus);
  updaters.push(time => {
    plus.rotation.y = time * .0012;
    plus.position.y = 5.9 + Math.sin(time * .002) * .18;
  });
  return group;
}

function buildDocumentsArchive(): THREE.Group {
  const group = new THREE.Group();
  const slab = neonBox(3.8, 5, 1.8, 0x2f8bff);
  slab.position.y = 2.5;
  group.add(slab);
  for (let i = 0; i < 3; i++) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, .14, .14),
      new THREE.MeshStandardMaterial({ color: 0x2f8bff, emissive: 0x2f8bff, emissiveIntensity: 1.1 }),
    );
    strip.position.set(0, 1.6 + i * 1.2, .98);
    group.add(strip);
  }
  return group;
}

function buildChatTower(): THREE.Group {
  const group = new THREE.Group();
  const shaftGeometry = new THREE.CylinderGeometry(.8, .95, 7, 12);
  const shaft = new THREE.Mesh(shaftGeometry, darkBody(0x35c3f5));
  shaft.add(edgeGlow(shaftGeometry, 0x35c3f5));
  shaft.position.y = 3.5;
  group.add(shaft);
  const ringMaterial = new THREE.MeshStandardMaterial({ color: 0x35c3f5, emissive: 0x35c3f5, emissiveIntensity: 1.2 });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.5, .07, 10, 40), ringMaterial);
  ringA.rotation.x = Math.PI / 2;
  ringA.position.y = 5.4;
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.15, .07, 10, 40), ringMaterial.clone());
  ringB.rotation.x = Math.PI / 2;
  ringB.position.y = 6.6;
  group.add(ringA, ringB);
  updaters.push(time => {
    ringA.rotation.z = time * .0009;
    ringB.rotation.z = -time * .0013;
  });
  return group;
}

function buildRetrievalRadar(): THREE.Group {
  const group = new THREE.Group();
  const base = neonBox(2, 1.1, 2, 0x9b4dff);
  base.position.y = .55;
  group.add(base);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.3, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), darkBody(0x9b4dff));
  dome.position.y = 1.1;
  group.add(dome);
  const scan = new THREE.Mesh(
    new THREE.TorusGeometry(1.45, .06, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0x9b4dff, emissive: 0x9b4dff, emissiveIntensity: 1.6 }),
  );
  scan.rotation.x = Math.PI / 2;
  scan.position.y = 2.1;
  group.add(scan);
  updaters.push(time => {
    scan.position.y = 2.1 + Math.sin(time * .0025) * .16;
    scan.rotation.z = time * .0015;
  });
  return group;
}

function makeWindowTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#04060f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const palette = ['#ffd76a', '#7fd4ff', '#c9f0ff'];
    let state = seed % 2147483647 || 1;
    const random = () => {
      state = state * 16807 % 2147483647;
      return state / 2147483647;
    };
    for (let y = 4; y < 124; y += 10) {
      for (let x = 4; x < 60; x += 10) {
        if (random() < .22) {
          ctx.globalAlpha = .3 + random() * .55;
          ctx.fillStyle = palette[Math.floor(random() * palette.length)];
          ctx.fillRect(x, y, 4, 6);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function buildFillerCity() {
  const windowTextures = [7, 1337, 9001, 424242].map(makeWindowTexture);
  const landmarkSpots = landmarks.map(spec => new THREE.Vector2(Math.sin(spec.angle) * spec.radius, Math.cos(spec.angle) * spec.radius));
  let placed = 0;
  let attempt = 0;
  while (placed < 44 && attempt < 300) {
    attempt++;
    const angle = Math.random() * Math.PI * 2;
    const radius = 3.6 + Math.random() * 11.5;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;
    if (landmarkSpots.some(spot => spot.distanceTo(new THREE.Vector2(x, z)) < 2.6)) continue;
    const height = .8 + Math.random() * 3.2;
    const texture = windowTextures[placed % windowTextures.length].clone();
    texture.needsUpdate = true;
    texture.repeat.set(1 + Math.floor(Math.random() * 2), Math.max(2, Math.round(height * 1.6)));
    const material = new THREE.MeshStandardMaterial({
      color: 0x0a0d1c,
      roughness: .8,
      metalness: .2,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: .8,
    });
    const building = new THREE.Mesh(new THREE.BoxGeometry(1, height, 1), material);
    building.position.set(x, height / 2, z);
    building.rotation.y = Math.random() * Math.PI;
    scene?.add(building);
    placed++;
  }
}

function setPointerNdc(event: PointerEvent) {
  const rect = container.value?.getBoundingClientRect();
  if (!rect || !camera) return;
  pointerNdc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  tipX.value = event.clientX - rect.left;
  tipY.value = event.clientY - rect.top;
}

function updateHover() {
  if (!camera) return;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(hitMeshes, false);
  const next = (hits[0]?.object.userData.route ? hits[0].object : null) as THREE.Mesh | null;
  const group = next ? cityGroups.find(candidate => candidate.userData.route === next.userData.route
    && candidate.userData.label === next.userData.label) ?? null : null;
  hoveredGroup = group;
  if (group) {
    tipText.value = String(group.userData.label);
    tipVisible.value = true;
    if (container.value) container.value.style.cursor = 'pointer';
  } else {
    tipVisible.value = false;
    if (container.value) container.value.style.cursor = 'grab';
  }
}

function onPointerMove(event: PointerEvent) {
  setPointerNdc(event);
  updateHover();
}

function onPointerLeave() {
  pointerNdc.set(-2, -2);
  hoveredGroup = null;
  tipVisible.value = false;
}

function onPointerDown(event: PointerEvent) {
  pointerDownAt = { x: event.clientX, y: event.clientY };
  if (controls) controls.autoRotate = false;
}

function onPointerUp(event: PointerEvent) {
  if (!pointerDownAt || !hoveredGroup) return;
  const moved = Math.hypot(event.clientX - pointerDownAt.x, event.clientY - pointerDownAt.y);
  if (moved < 6) {
    void router.push(String(hoveredGroup.userData.route));
    tipVisible.value = false;
  }
  pointerDownAt = null;
}

function tick(time: number) {
  if (disposed) return;
  frameId = requestAnimationFrame(tick);
  controls?.update();
  for (const updater of updaters) updater(time);
  for (const group of cityGroups) {
    const target = group === hoveredGroup ? 1.12 : 1;
    group.scale.lerp({ x: target, y: target, z: target } as THREE.Vector3, .12);
  }
  renderer?.render(scene!, camera!);
}

onMounted(() => {
  const host = container.value;
  if (!host) return;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000004, 1);
    host.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x000004, .026);

    camera = new THREE.PerspectiveCamera(50, 1, .1, 120);
    camera.position.set(0, 9.5, 15.5);

    scene.add(new THREE.AmbientLight(0x3a4a80, .9));
    const keyLight = new THREE.DirectionalLight(0x8fa4ff, .9);
    keyLight.position.set(6, 14, 8);
    scene.add(keyLight);
    const core = new THREE.PointLight(0x66aaff, 90, 50, 1.8);
    core.position.set(0, 11, 0);
    scene.add(core);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(32, 48),
      new THREE.MeshStandardMaterial({ color: 0x03040a, roughness: .9, metalness: .1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const grid = new THREE.GridHelper(60, 60, 0x1b2a55, 0x0c1230);
    grid.position.y = .02;
    scene.add(grid);

    for (const spec of landmarks) {
      const group = landmarkGroup(spec);
      scene.updateMatrixWorld(true);
      addHitBox(group);
    }
    buildFillerCity();

    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 2.6, 0);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = .06;
    controls.minDistance = 9;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI / 2.06;
    controls.autoRotate = true;
    controls.autoRotateSpeed = .55;

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    resizeObserver = new ResizeObserver(entries => {
      const entry = entries[0];
      if (!entry || !renderer || !camera) return;
      const { width, height } = entry.contentRect;
      if (width < 2 || height < 2) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    });
    resizeObserver.observe(host);

    frameId = requestAnimationFrame(tick);
  } catch {
    failed.value = true;
  }
});

onUnmounted(() => {
  disposed = true;
  cancelAnimationFrame(frameId);
  resizeObserver?.disconnect();
  const element = renderer?.domElement;
  element?.removeEventListener('pointermove', onPointerMove);
  element?.removeEventListener('pointerleave', onPointerLeave);
  element?.removeEventListener('pointerdown', onPointerDown);
  element?.removeEventListener('pointerup', onPointerUp);
  controls?.dispose();
  scene?.traverse(object => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) material.forEach(item => item.dispose());
    else material?.dispose?.();
  });
  renderer?.dispose();
  element?.remove();
});
</script>

<template>
  <div v-if="!failed" ref="container" class="neon-city">
    <div v-if="tipVisible" class="city-tip" :style="{ left: `${tipX}px`, top: `${tipY}px` }">{{ tipText }}</div>
  </div>
  <nav v-else class="city-fallback" aria-label="快捷入口">
    <RouterLink to="/courses">课程管理</RouterLink>
    <RouterLink to="/documents">资料管理</RouterLink>
    <RouterLink to="/chat">课程问答</RouterLink>
    <RouterLink to="/retrieval">检索调试</RouterLink>
  </nav>
</template>
