const canvas = document.getElementById('game-canvas');
const timerEl = document.getElementById('timer-val');
const bestEl = document.getElementById('best-val');
const speedEl = document.getElementById('speed-val');
const cpEl = document.getElementById('cp-val');
const courseNameEl = document.getElementById('course-name');
const medalsEl = document.getElementById('medals-display');
const finishModal = document.getElementById('finish-modal');
const finishTimeEl = document.getElementById('finish-time');
const earnedMedalEl = document.getElementById('earned-medal');
const editorBar = document.getElementById('editor-bar');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.Fog(0x0f172a, 60, 260);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 400);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.95);
scene.add(hemiLight);
const sunLight = new THREE.DirectionalLight(0xffffff, 0.9);
sunLight.position.set(50, 100, 40);
scene.add(sunLight);

for (let i = 0; i < 24; i++) {
  const h = 25 + Math.random() * 65;
  const pillar = new THREE.Mesh(
    new THREE.BoxGeometry(10, h, 10),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, flatShading: true })
  );
  const side = i % 2 === 0 ? 1 : -1;
  pillar.position.set(side * (35 + Math.random() * 70), -h / 2 - 5, -i * 15 + 20);
  scene.add(pillar);
}

const trackGroup = new THREE.Group();
scene.add(trackGroup);

function createLowPolyCar(colorHex, isGhost = false) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x94a3b8 : colorHex,
    flatShading: true,
    transparent: isGhost,
    opacity: isGhost ? 0.35 : 1.0
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 4.2), mat);
  body.position.y = 0.5;
  group.add(body);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.35, 1.2), mat);
  nose.position.set(0, 0.42, -2.4);
  group.add(nose);

  const cockpit = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.5, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, flatShading: true, transparent: isGhost, opacity: isGhost ? 0.35 : 1 })
  );
  cockpit.position.set(0, 0.9, 0.1);
  group.add(cockpit);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 0.5), mat);
  wing.position.set(0, 1.15, 1.85);
  group.add(wing);

  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.38, 10);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x090d16, flatShading: true, transparent: isGhost, opacity: isGhost ? 0.35 : 1 });
  [
    [-1.15, 0.42, -1.35],
    [1.15, 0.42, -1.35],
    [-1.15, 0.42, 1.35],
    [1.15, 0.42, 1.35]
  ].forEach(([wx, wy, wz]) => {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, wy, wz);
    group.add(w);
  });

  scene.add(group);
  return group;
}

const playerCar = createLowPolyCar(0x38bdf8, false);
const ghostCar = createLowPolyCar(0xffffff, true);
ghostCar.visible = false;

let courses = {};
let activeCourseKey = 'course1';
let currentCourse = null;
let colliders = [];
let checkpoints = [];
let boostPads = [];
let finishGate = null;

const state = {
  x: 0,
  y: 1,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  angle: 0,
  grounded: false
};

let nextCheckpoint = 1;
let totalCheckpoints = 0;
let startTime = null;
let finished = false;
let keys = {};

let bestTime = null;
let bestGhost = [];
let currentGhost = [];
let ghostFrame = 0;

let editorMode = false;
let cursorPos = { x: 0, y: 0, z: -20 };
const cursorMesh = new THREE.Mesh(
  new THREE.BoxGeometry(16, 1, 20),
  new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true })
);
cursorMesh.visible = false;
scene.add(cursorMesh);

window.addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  keys[e.code] = true;

  if (editorMode) {
    if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') cursorPos.z -= 20;
    if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') cursorPos.z += 20;
    if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') cursorPos.x -= 10;
    if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') cursorPos.x += 10;
    cursorMesh.position.set(cursorPos.x, cursorPos.y, cursorPos.z);
    return;
  }

  if (e.key.toLowerCase() === 'r') resetRun();
  if (!startTime && !finished && (keys['w'] || keys['ArrowUp'])) {
    startTime = performance.now();
    currentGhost = [];
    ghostFrame = 0;
  }
});

window.addEventListener('keyup', e => {
  keys[e.key.toLowerCase()] = false;
  keys[e.code] = false;
});

async function init() {
  try {
    const res = await fetch('./data/tracks.json');
    if (!res.ok) throw new Error('JSON not found');
    courses = await res.json();
  } catch {
    courses = {
      course1: {
        name: "01 // SUNSET RIDGE",
        medals: { author: 10.5, gold: 12.0, silver: 15.0, bronze: 20.0 },
        start: { x: 0, y: 1, z: 0, angle: 0 },
        pieces: [
          { type: "straight", x: 0, y: 0, z: 0 },
          { type: "straight", x: 0, y: 0, z: -20 },
          { type: "checkpoint", x: 0, y: 0, z: -40, index: 1 },
          { type: "ramp", x: 0, y: 0, z: -60 },
          { type: "straight", x: 0, y: 0, z: -100 },
          { type: "boost", x: 0, y: 0, z: -120 },
          { type: "checkpoint", x: 0, y: 0, z: -140, index: 2 },
          { type: "straight", x: 0, y: 0, z: -160 },
          { type: "finish", x: 0, y: 0, z: -180 }
        ]
      },
      course2: {
        name: "02 // SKYLINE CHICANE",
        medals: { author: 13.0, gold: 15.0, silver: 18.5, bronze: 24.0 },
        start: { x: 0, y: 1, z: 0, angle: 0 },
        pieces: [
          { type: "straight", x: 0, y: 0, z: 0 },
          { type: "boost", x: 0, y: 0, z: -20 },
          { type: "ramp", x: 0, y: 0, z: -40 },
          { type: "checkpoint", x: 0, y: 0, z: -85, index: 1 },
          { type: "straight", x: -10, y: 0, z: -105 },
          { type: "straight", x: -10, y: 0, z: -125 },
          { type: "checkpoint", x: -10, y: 0, z: -145, index: 2 },
          { type: "straight", x: 0, y: 0, z: -165 },
          { type: "boost", x: 0, y: 0, z: -185 },
          { type: "finish", x: 0, y: 0, z: -205 }
        ]
      }
    };
  }
  loadCourse('course1');
}

function loadCourse(key) {
  if (!courses[key]) return;
  activeCourseKey = key;
  currentCourse = JSON.parse(JSON.stringify(courses[key]));

  document.querySelectorAll('.course-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById(`btn-${key}`);
  if (btn) btn.classList.add('active');

  courseNameEl.textContent = currentCourse.name;
  const m = currentCourse.medals;
  medalsEl.innerHTML = `
    <span class="medal-author">AUTHOR ${m.author.toFixed(2)}s</span>
    <span class="medal-gold">GOLD ${m.gold.toFixed(2)}s</span>
    <span class="medal-silver">SILVER ${m.silver.toFixed(2)}s</span>
    <span class="medal-bronze">BRONZE ${m.bronze.toFixed(2)}s</span>
  `;

  bestTime = parseFloat(localStorage.getItem(`turbocircuit_best_${key}`)) || null;
  bestGhost = JSON.parse(localStorage.getItem(`turbocircuit_ghost_${key}`) || '[]');
  bestEl.textContent = bestTime ? `${bestTime.toFixed(2)}s` : '--.--s';

  buildCourseMesh();
  resetRun();
}

function buildCourseMesh() {
  while (trackGroup.children.length > 0) trackGroup.remove(trackGroup.children);
  colliders = [];
  checkpoints = [];
  boostPads = [];
  finishGate = null;

  let cpCounter = 1;

  currentCourse.pieces.forEach(p => {
    const w = 16;
    const l = 20;

    if (p.type === 'ramp') {
      const rampGeo = new THREE.BoxGeometry(w, 0.8, 24);
      const rampMat = new THREE.MeshStandardMaterial({ color: 0x334155, flatShading: true });
      const mesh = new THREE.Mesh(rampGeo, rampMat);
      mesh.position.set(p.x, p.y + 1.8, p.z - 2);
      mesh.rotation.x = 0.22;
      trackGroup.add(mesh);

      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.4, 0.2, 24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      stripe.position.set(p.x, p.y + 1.8, p.z - 2);
      stripe.rotation.x = 0.22;
      trackGroup.add(stripe);

      colliders.push({ type: 'ramp', x: p.x, y: p.y, z: p.z - 2, w, l: 24 });
    } else {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.8, l),
        new THREE.MeshStandardMaterial({ color: 0x334155, flatShading: true })
      );
      tile.position.set(p.x, p.y - 0.4, p.z);
      trackGroup.add(tile);

      const curbMat = new THREE.MeshBasicMaterial({ color: p.type === 'finish' ? 0x34d399 : 0x38bdf8 });
      const leftCurb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, l), curbMat);
      leftCurb.position.set(p.x - w / 2, p.y + 0.1, p.z);
      const rightCurb = leftCurb.clone();
      rightCurb.position.x = p.x + w / 2;
      trackGroup.add(leftCurb, rightCurb);

      colliders.push({ type: 'flat', x: p.x, y: p.y, z: p.z, w, l });
    }

    if (p.type === 'boost') {
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(5, 0.15, 8),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      pad.position.set(p.x, p.y + 0.08, p.z);
      trackGroup.add(pad);
      boostPads.push({ x: p.x, y: p.y, z: p.z });
    }

    if (p.type === 'checkpoint') {
      const idx = p.index || cpCounter++;
      const arch = new THREE.Mesh(
        new THREE.BoxGeometry(w, 7, 0.8),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true })
      );
      arch.position.set(p.x, p.y + 3.5, p.z);
      trackGroup.add(arch);
checkpoints.push({ x: p.x, y: p.y, z: p.z, index: idx, mesh: arch });
}
if (p.type === 'finish') {
const arch = new THREE.Mesh(
new THREE.BoxGeometry(w, 8, 1.2),
new THREE.MeshBasicMaterial({ color: 0x34d399, wireframe: true })
);
arch.position.set(p.x, p.y + 4, p.z);
trackGroup.add(arch);
finishGate = { x: p.x, y: p.y, z: p.z };
}
});
totalCheckpoints = checkpoints.length;
cpEl.textContent = CHECKPOINTS: 0 / ${totalCheckpoints};
}
function resetRun() {
if (!currentCourse) return;
state.x = currentCourse.start.x;
state.y = currentCourse.start.y;
state.z = currentCourse.start.z;
state.vx = 0;
state.vy = 0;
state.vz = 0;
state.angle = currentCourse.start.angle || 0;
nextCheckpoint = 1;
startTime = null;
finished = false;
currentGhost = [];
ghostFrame = 0;
ghostCar.visible = false;
timerEl.textContent = '0.00s';
cpEl.textContent = CHECKPOINTS: 0 / ${totalCheckpoints};
checkpoints.forEach(c => c.mesh.material.color.set(0xf59e0b));
finishModal.classList.add('hidden');
}
function toggleEditor() {
editorMode = !editorMode;
editorBar.classList.toggle('hidden', !editorMode);
cursorMesh.visible = editorMode;
document.getElementById('btn-editor').classList.toggle('active', editorMode);
if (editorMode) {
camera.position.set(cursorPos.x, 28, cursorPos.z + 25);
camera.lookAt(cursorPos.x, 0, cursorPos.z);
} else {
resetRun();
}
}
function placePiece(type) {
if (!editorMode || !currentCourse) return;
currentCourse.pieces.push({ type, x: cursorPos.x, y: cursorPos.y, z: cursorPos.z });
cursorPos.z -= 20;
cursorMesh.position.set(cursorPos.x, cursorPos.y, cursorPos.z);
buildCourseMesh();
}
function clearCustomPieces() {
if (!currentCourse) return;
currentCourse.pieces = [{ type: 'straight', x: 0, y: 0, z: 0 }];
cursorPos = { x: 0, y: 0, z: -20 };
cursorMesh.position.set(0, 0, -20);
buildCourseMesh();
}
function updatePhysics() {
if (editorMode) {
camera.position.lerp(new THREE.Vector3(cursorPos.x, 28, cursorPos.z + 25), 0.15);
camera.lookAt(cursorPos.x, 0, cursorPos.z);
return;
}
if (!currentCourse || finished) return;
const forward = keys['w'] || keys['ArrowUp'];
const brake = keys['s'] || keys['ArrowDown'];
const left = keys['a'] || keys['ArrowLeft'];
const right = keys['d'] || keys['ArrowRight'];
const drift = keys['Space'];
const dirX = -Math.sin(state.angle);
const dirZ = -Math.cos(state.angle);
if (forward) {
state.vx += dirX * 0.042;
state.vz += dirZ * 0.042;
}
if (brake) {
state.vx -= dirX * 0.025;
state.vz -= dirZ * 0.025;
}
const speed = Math.hypot(state.vx, state.vz);
if (speed > 0.04) {
const turnRate = drift ? 0.056 : 0.042;
if (left) state.angle += turnRate;
if (right) state.angle -= turnRate;
}
const forwardDot = state.vx * dirX + state.vz * dirZ;
const latX = state.vx - forwardDot * dirX;
const latZ = state.vz - forwardDot * dirZ;
const grip = drift ? 0.96 : 0.9;
state.vx = (dirX * forwardDot + latX * grip) * 0.985;
state.vz = (dirZ * forwardDot + latZ * grip) * 0.985;
if (speed > 1.75) {
state.vx = (state.vx / speed) * 1.75;
state.vz = (state.vz / speed) * 1.75;
}
state.vy -= 0.032;
state.x += state.vx;
state.y += state.vy;
state.z += state.vz;
state.grounded = false;
for (const c of colliders) {
if (Math.abs(state.x - c.x) <= c.w / 2 + 0.8 && Math.abs(state.z - c.z) <= c.l / 2 + 1.5) {
let floorY = c.y;
if (c.type === 'ramp') {
const progress = (c.z + c.l / 2 - state.z) / c.l;
floorY = Math.max(0, progress * 4.5);
if (forward && state.y <= floorY + 0.6) state.vy = 0.52;
}
if (state.y <= floorY + 0.25 && state.vy <= 0.1) {
state.y = floorY;
state.vy = 0;
state.grounded = true;
}
}
}
for (const b of boostPads) {
if (Math.abs(state.x - b.x) < 3.5 && Math.abs(state.z - b.z) < 4.5 && Math.abs(state.y - b.y) < 2) {
state.vx = dirX * 2.45;
state.vz = dirZ * 2.45;
}
}
for (const cp of checkpoints) {
if (cp.index === nextCheckpoint && Math.abs(state.x - cp.x) < 8 && Math.abs(state.z - cp.z) < 3.5) {
cp.mesh.material.color.set(0x34d399);
cpEl.textContent = CHECKPOINTS: ${nextCheckpoint} / ${totalCheckpoints};
nextCheckpoint++;
}
}
if (state.y < -16) {
resetRun();
return;
}
if (startTime) {
const elapsed = (performance.now() - startTime) / 1000;
timerEl.textContent = ${elapsed.toFixed(2)}s;
currentGhost.push({
x: Math.round(state.x * 100) / 100,
y: Math.round(state.y * 100) / 100,
z: Math.round(state.z * 100) / 100,
angle: Math.round(state.angle * 1000) / 1000
});
if (bestGhost.length > 0) {
ghostCar.visible = true;
const f = bestGhost[Math.min(ghostFrame, bestGhost.length - 1)];
ghostCar.position.set(f.x, f.y, f.z);
ghostCar.rotation.y = f.angle;
if (ghostFrame < bestGhost.length - 1) ghostFrame++;
}
if (
finishGate &&
nextCheckpoint > totalCheckpoints &&
Math.abs(state.x - finishGate.x) < 8 &&
Math.abs(state.z - finishGate.z) < 3.5
) {
finished = true;
if (!bestTime || elapsed < bestTime) {
bestTime = elapsed;
bestGhost = [...currentGhost];
localStorage.setItem(turbocircuit_best_${activeCourseKey}, bestTime.toFixed(2));
try {
localStorage.setItem(turbocircuit_ghost_${activeCourseKey}, JSON.stringify(bestGhost));
} catch {}
bestEl.textContent = ${bestTime.toFixed(2)}s;
}
const m = currentCourse.medals;
let badge = 'FINISHED';
if (elapsed <= m.author) badge = '★ AUTHOR MEDAL ★';
else if (elapsed <= m.gold) badge = '🥇 GOLD MEDAL';
else if (elapsed <= m.silver) badge = '🥈 SILVER MEDAL';
else if (elapsed <= m.bronze) badge = '🥉 BRONZE MEDAL';
finishTimeEl.textContent = FINAL TIME: ${elapsed.toFixed(2)}s;
earnedMedalEl.textContent = badge;
finishModal.classList.remove('hidden');
}
}
playerCar.position.set(state.x, state.y, state.z);
playerCar.rotation.y = state.angle;
playerCar.rotation.x = state.grounded ? 0 : state.vy * 0.4;
const camX = state.x + Math.sin(state.angle) * 10.5;
const camZ = state.z + Math.cos(state.angle) * 10.5;
camera.position.lerp(new THREE.Vector3(camX, state.y + 4.8, camZ), 0.18);
camera.lookAt(state.x - Math.sin(state.angle) * 8, state.y + 1.2, state.z - Math.cos(state.angle) * 8);
speedEl.textContent = Math.round(speed * 195);
}
function animate() {
requestAnimationFrame(animate);
updatePhysics();
renderer.render(scene, camera);
}
init();
animate();
