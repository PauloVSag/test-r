import * as THREE from "three";
import globalConfig from "../../config/global.config.json";
import level0101 from "../../levels/01_01.level.json";
import world01 from "../../config/world_01.json";
import { createInitialSimState, stepSimulation } from "../sim/simulation";
import { GlobalConfig, LevelFile, ObstacleType, SimInputFrame, SimState, WorldDefinition } from "../sim/types";
import { computeUnlockedActions } from "../solver/validator";

const statusEl = document.getElementById("status")!;
const timeEl = document.getElementById("time")!;
const zposEl = document.getElementById("zpos")!;
const coinsEl = document.getElementById("coins")!;
const lettersEl = document.getElementById("letters")!;
const levelNameEl = document.getElementById("levelName")!;

function showError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  statusEl.textContent = `Error: ${msg}`;
  console.error(err);
}

window.addEventListener("error", (e) => showError(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => showError(e.reason));

try {
  const config = globalConfig as unknown as GlobalConfig;
  const level = level0101 as LevelFile;
  levelNameEl.textContent = level.id;
  const unlocked = computeUnlockedActions([world01 as WorldDefinition], level.world);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111318);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 400);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.position = "fixed";
  renderer.domElement.style.top = "0";
  renderer.domElement.style.left = "0";
  renderer.domElement.style.zIndex = "0";
  document.body.appendChild(renderer.domElement);

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
  dirLight.position.set(10, 25, -10);
  scene.add(dirLight);

  const floorGeo = new THREE.BoxGeometry(level.size.x, 0.2, level.size.z + 20);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x334155 });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.set((level.size.x - 1) * 0.5, -0.1, (level.size.z + 20) * 0.5 - 10);
  scene.add(floorMesh);

  const finishMesh = new THREE.Mesh(
    new THREE.BoxGeometry(level.size.x, 0.4, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x22c55e })
  );
  finishMesh.position.set((level.size.x - 1) * 0.5, 0.2, level.size.z);
  scene.add(finishMesh);

  const playerMesh = new THREE.Mesh(
    new THREE.BoxGeometry(config.player.width, config.player.height, config.player.depth),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8 })
  );
  scene.add(playerMesh);

  const attackBoxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 2),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, wireframe: true })
  );
  attackBoxMesh.visible = false;
  scene.add(attackBoxMesh);

  const obstacleMeshes = new Map<number, THREE.Mesh>();
  for (const obs of level.obstacles) {
    const id = obs.id ?? 0;
    const color = obs.t === ObstacleType.Wall ? 0xef4444 : 0xf97316;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.9), new THREE.MeshStandardMaterial({ color }));
    mesh.position.set(obs.x, obs.y + 0.5, obs.z);
    scene.add(mesh);
    obstacleMeshes.set(id, mesh);
  }

  const collectibleMeshes = new Map<number, THREE.Mesh>();
  for (const col of level.collectibles) {
    const id = col.id ?? 0;
    const isLetter = col.kind === "letter";
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(isLetter ? 0.55 : 0.35, isLetter ? 0.55 : 0.35, isLetter ? 0.55 : 0.35),
      new THREE.MeshStandardMaterial({ color: isLetter ? 0xc084fc : 0xfbbf24 })
    );
    mesh.position.set(col.x, col.y, col.z);
    scene.add(mesh);
    collectibleMeshes.set(id, mesh);
  }

  let simState: SimState = createInitialSimState(level, config);
  let chargeHeld = false;
  const queued: SimInputFrame = {};

  function resetRun() {
    simState = createInitialSimState(level, config);
    chargeHeld = false;
    queued.laneLeft = false;
    queued.laneRight = false;
    queued.jumpPressed = false;
    queued.duckPressed = false;
    queued.attackPressed = false;
    queued.chargeReleased = false;
  }

  // Keyboard input
  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (e.code === "KeyA" || e.code === "ArrowLeft") queued.laneRight = true;
    if (e.code === "KeyD" || e.code === "ArrowRight") queued.laneLeft = true;
    if (e.code === "KeyW" || e.code === "Space") queued.jumpPressed = true;
    if (e.code === "KeyS" || e.code === "ArrowDown") queued.duckPressed = true;
    if (e.code === "KeyJ") queued.attackPressed = true;
    if (e.code === "KeyK") {
      chargeHeld = true;
    }
    if (e.code === "KeyR") {
      resetRun();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "KeyK") {
      chargeHeld = false;
      queued.chargeReleased = true;
    }
  });

  // Mobile swipe & tap input
  let touchStartX = 0;
  let touchStartY = 0;
  let touchActive = false;
  const swipeThresholdPx = 28;

  window.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 0) return;
      if (simState.dead || simState.finished) {
        resetRun();
        return;
      }
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchActive = true;
    },
    { passive: true }
  );

  window.addEventListener(
    "touchend",
    (e) => {
      if (!touchActive || e.changedTouches.length === 0) return;
      touchActive = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (Math.max(absX, absY) < swipeThresholdPx) {
        queued.attackPressed = true;
        return;
      }

      if (absX > absY) {
        if (dx < 0) queued.laneRight = true;
        else queued.laneLeft = true;
      } else {
        if (dy < 0) queued.jumpPressed = true;
        else queued.duckPressed = true;
      }
    },
    { passive: true }
  );

  let accumulator = 0;
  let lastTime = performance.now();

  function renderSync() {
    const h = simState.duckTimer > 0 ? config.player.duckHeight : config.player.height;
    playerMesh.scale.set(1, h / config.player.height, 1);
    playerMesh.position.set(simState.lane, simState.y + h * 0.5, simState.z);

    if (simState.attackTimer > 0) {
      attackBoxMesh.visible = true;
      attackBoxMesh.scale.set(1, 1, 2);
      attackBoxMesh.position.set(simState.lane, simState.y + h * 0.5, simState.z + 1.0);
    } else if (simState.chargedActiveTimer > 0) {
      attackBoxMesh.visible = true;
      attackBoxMesh.scale.set(2, 2, 4);
      attackBoxMesh.position.set(simState.lane, simState.y + h * 0.5, simState.z + 1.0);
    } else {
      attackBoxMesh.visible = false;
    }

    for (const obs of simState.obstacles) {
      const mesh = obstacleMeshes.get(obs.id);
      if (!mesh) continue;
      mesh.visible = obs.alive;
      mesh.position.z = obs.z;
    }

    for (const col of simState.collectibles) {
      const mesh = collectibleMeshes.get(col.id);
      if (!mesh) continue;
      mesh.visible = !col.collected;
      if (!col.collected) {
        mesh.rotation.y += 0.04;
      }
    }

    camera.position.set(simState.lane, simState.y + 4.5, simState.z - 7.5);
    camera.lookAt(simState.lane, simState.y + 1.0, simState.z + 8.0);

    statusEl.textContent = simState.dead ? "Dead (Tap or R)" : simState.finished ? "Finished! (Tap or R)" : "Running";
    timeEl.textContent = `${simState.time.toFixed(1)}s`;
    zposEl.textContent = simState.z.toFixed(1);
    coinsEl.textContent = String(simState.coinsCollected);
    lettersEl.textContent = `${simState.lettersCollected.length}/4`;
  }

  function loop(now: number) {
    try {
      const frameDt = Math.min((now - lastTime) / 1000, 0.25);
      lastTime = now;
      accumulator += frameDt;

      while (accumulator >= config.fixedTimestep) {
        const frameInput: SimInputFrame = {
          ...queued,
          chargeHeld
        };
        queued.laneLeft = false;
        queued.laneRight = false;
        queued.jumpPressed = false;
        queued.duckPressed = false;
        queued.attackPressed = false;
        queued.chargeReleased = false;

        simState = stepSimulation(simState, frameInput, level, config, unlocked);
        accumulator -= config.fixedTimestep;
      }

      renderSync();
      renderer.render(scene, camera);
    } catch (err) {
      showError(err);
      return;
    }
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
} catch (err) {
  showError(err);
}