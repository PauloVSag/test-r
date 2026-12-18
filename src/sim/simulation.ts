import {
  ActionType,
  CollectibleInstance,
  GlobalConfig,
  LevelFile,
  ObstacleInstance,
  ObstacleType,
  SimInputFrame,
  SimState
} from "./types";

function jumpInitialVelocity(apexDelta: number, duration: number): number {
  const halfT = Math.max(duration * 0.5, 0.05);
  return (2 * apexDelta) / halfT;
}

function jumpGravity(apexDelta: number, duration: number): number {
  const halfT = Math.max(duration * 0.5, 0.05);
  return (2 * apexDelta) / (halfT * halfT);
}

export function createInitialSimState(level: LevelFile, config: GlobalConfig): SimState {
  const startLane = Math.floor(level.size.x / 2);
  const dirSign = level.movingEnemyDirection === "AwayFromPlayer" ? 1 : -1;

  const obstacles: ObstacleInstance[] = level.obstacles.map((o, idx) => ({
    id: o.id ?? idx + 1,
    t: o.t,
    x: o.x,
    y: o.y,
    z: o.z,
    alive: true,
    baseZ: o.z,
    patrolPhase: dirSign
  }));

  const collectibles: CollectibleInstance[] = level.collectibles.map((c, idx) => ({
    id: c.id ?? idx + 1,
    kind: c.kind,
    x: c.x,
    y: c.y,
    z: c.z,
    index: c.index,
    collected: false
  }));

  return {
    tick: 0,
    time: 0,
    lane: startLane,
    y: 0,
    vy: 0,
    z: 0,
    grounded: true,
    laneCooldownTimer: 0,
    duckTimer: 0,
    skyDiving: false,
    attackTimer: 0,
    attackCooldownTimer: 0,
    charging: false,
    chargeTimer: 0,
    chargedReady: false,
    chargedActiveTimer: 0,
    bufferedAction: null,
    bufferTimer: 0,
    coinsCollected: 0,
    lettersCollected: [],
    enemiesDestroyed: 0,
    dead: false,
    finished: false,
    obstacles,
    collectibles
  };
}

export function stepSimulation(
  state: SimState,
  input: SimInputFrame,
  level: LevelFile,
  config: GlobalConfig,
  unlockedActions: Set<ActionType>
): SimState {
  if (state.dead || state.finished) return state;

  const dt = config.fixedTimestep;
  const pCfg = config.player;
  const g = jumpGravity(pCfg.singleJumpApexDelta, pCfg.singleJumpDuration);
  const vSingle = jumpInitialVelocity(pCfg.singleJumpApexDelta, pCfg.singleJumpDuration);

  const next: SimState = {
    ...state,
    tick: state.tick + 1,
    time: Number(((state.tick + 1) * dt).toFixed(6)),
    lettersCollected: [...state.lettersCollected],
    obstacles: state.obstacles.map((o) => ({ ...o })),
    collectibles: state.collectibles.map((c) => ({ ...c }))
  };

  next.laneCooldownTimer = Math.max(0, next.laneCooldownTimer - dt);
  next.duckTimer = Math.max(0, next.duckTimer - dt);
  next.attackTimer = Math.max(0, next.attackTimer - dt);
  next.attackCooldownTimer = Math.max(0, next.attackCooldownTimer - dt);
  next.chargedActiveTimer = Math.max(0, next.chargedActiveTimer - dt);

  if (next.bufferTimer > 0) {
    next.bufferTimer = Math.max(0, next.bufferTimer - dt);
    if (next.bufferTimer === 0) next.bufferedAction = null;
  }

  if (input.chargeHeld && !next.charging && !next.chargedReady) {
    next.charging = true;
    next.chargeTimer = 0;
  }
  if (next.charging) {
    if (input.chargeHeld) {
      next.chargeTimer += dt;
      if (next.chargeTimer >= pCfg.chargeDuration) {
        next.charging = false;
        next.chargedReady = true;
      }
    } else if (input.chargeReleased) {
      next.charging = false;
      next.chargeTimer = 0;
      if (unlockedActions.has("Attack") && next.attackCooldownTimer <= 0) {
        next.attackTimer = pCfg.attackDuration;
        next.attackCooldownTimer = pCfg.attackCooldown;
      }
    }
  }
  if (next.chargedReady && input.chargeReleased) {
    next.chargedReady = false;
    next.chargeTimer = 0;
    if (unlockedActions.has("ChargedAttackRelease")) {
      next.chargedActiveTimer = pCfg.chargedActiveDuration;
    }
  }

  const tryBuffer = (act: ActionType) => {
    if (unlockedActions.has(act)) {
      next.bufferedAction = act;
      next.bufferTimer = config.inputBufferSeconds;
    }
  };

  if (input.laneLeft) tryBuffer("LaneLeft");
  else if (input.laneRight) tryBuffer("LaneRight");
  else if (input.jumpPressed) tryBuffer("Jump");
  else if (input.duckPressed) {
    if (!next.grounded && unlockedActions.has("SkyDive")) {
      tryBuffer("SkyDive");
    } else if (unlockedActions.has("Duck")) {
      tryBuffer("Duck");
    }
  } else if (input.attackPressed && !next.charging && !next.chargedReady) {
    tryBuffer("Attack");
  }

  if (next.bufferedAction) {
    const act = next.bufferedAction;
    if (act === "LaneLeft" && next.laneCooldownTimer <= 0 && next.lane > 0) {
      next.lane -= 1;
      next.laneCooldownTimer = pCfg.laneCooldown;
      next.bufferedAction = null;
    } else if (act === "LaneRight" && next.laneCooldownTimer <= 0 && next.lane < level.size.x - 1) {
      next.lane += 1;
      next.laneCooldownTimer = pCfg.laneCooldown;
      next.bufferedAction = null;
    } else if (act === "Jump") {
      if (next.grounded) {
        next.vy = vSingle;
        next.grounded = false;
        next.skyDiving = false;
        next.bufferedAction = null;
      } else if (unlockedActions.has("DoubleJump")) {
        next.vy = Math.sqrt(2 * g * pCfg.doubleJumpApexDelta);
        next.skyDiving = false;
        next.bufferedAction = null;
      }
    } else if (act === "Duck" && next.grounded) {
      next.duckTimer = pCfg.duckDuration;
      next.bufferedAction = null;
    } else if (act === "SkyDive" && !next.grounded) {
      next.skyDiving = true;
      next.duckTimer = Math.max(next.duckTimer, pCfg.duckDuration);
      next.bufferedAction = null;
    } else if (act === "Attack" && next.attackCooldownTimer <= 0 && !next.charging && !next.chargedReady) {
      next.attackTimer = pCfg.attackDuration;
      next.attackCooldownTimer = pCfg.attackCooldown;
      next.bufferedAction = null;
    }
  }

  const prevZ = next.z;
  next.z += level.runSpeed * dt;

  for (const obs of next.obstacles) {
    if (!obs.alive) continue;
    if (obs.t === ObstacleType.MovingZWeakEnemy) {
      const range = config.movingEnemy.patrolRange;
      const offset = Math.sin(next.time * (config.movingEnemy.speed / Math.max(range, 0.1)) + (obs.patrolPhase < 0 ? Math.PI : 0)) * range;
      obs.z = obs.baseZ + offset;
    }
  }

  const prevY = next.y;
  if (next.skyDiving) {
    next.y -= pCfg.skyDiveSpeed * dt;
  } else if (!next.grounded || next.vy > 0) {
    next.vy -= g * dt;
    next.y += next.vy * dt;
  }

  if (next.y <= 0) {
    next.y = 0;
    next.vy = 0;
    next.grounded = true;
    next.skyDiving = false;
  }

  const playerHeight = next.duckTimer > 0 ? pCfg.duckHeight : pCfg.height;
  const playerMinY = next.y;
  const playerMaxY = next.y + playerHeight;
  const playerMinZ = next.z - pCfg.depth * 0.5;
  const playerMaxZ = next.z + pCfg.depth * 0.5;

  const overlapsStrict = (
    aMinX: number, aMaxX: number, aMinY: number, aMaxY: number, aMinZ: number, aMaxZ: number,
    bMinX: number, bMaxX: number, bMinY: number, bMaxY: number, bMinZ: number, bMaxZ: number
  ) => aMaxX > bMinX && aMinX < bMaxX && aMaxY > bMinY && aMinY < bMaxY && aMaxZ > bMinZ && aMinZ < bMaxZ;

  const isEnemy = (t: ObstacleType) =>
    t === ObstacleType.StaticWeakEnemy ||
    t === ObstacleType.MovingZWeakEnemy ||
    t === ObstacleType.StrongEnemy ||
    t === ObstacleType.SkyDiveEnemy;

  const tryDestroyWithActiveAttack = (obs: ObstacleInstance): boolean => {
    if (!obs.alive) return false;
    const obsMinX = obs.x - 0.5, obsMaxX = obs.x + 0.5;
    const obsMinY = obs.y, obsMaxY = obs.y + 1.0;
    const obsMinZ = obs.z - 0.5, obsMaxZ = obs.z + 0.5;

    if (next.chargedActiveTimer > 0) {
      const [hx, hy, hz] = pCfg.chargedHalfExtents;
      const centerZ = next.z + 1.0;
      if (overlapsStrict(
        next.lane - hx, next.lane + hx,
        next.y + playerHeight * 0.5 - hy, next.y + playerHeight * 0.5 + hy,
        centerZ - hz, centerZ + hz,
        obsMinX, obsMaxX, obsMinY, obsMaxY, obsMinZ, obsMaxZ
      )) {
        if (obs.t !== ObstacleType.Spikes && obs.t !== ObstacleType.SkyDiveEnemy) {
          obs.alive = false;
          if (isEnemy(obs.t)) next.enemiesDestroyed += 1;
          return true;
        }
      }
    }

    if (next.attackTimer > 0) {
      const [hx, hy, hz] = pCfg.attackHalfExtents;
      const centerZ = next.z + 1.0;
      if (overlapsStrict(
        next.lane - hx, next.lane + hx,
        next.y + playerHeight * 0.5 - hy, next.y + playerHeight * 0.5 + hy,
        centerZ - hz, centerZ + hz,
        obsMinX, obsMaxX, obsMinY, obsMaxY, obsMinZ, obsMaxZ
      )) {
        if (obs.t === ObstacleType.StaticWeakEnemy || obs.t === ObstacleType.MovingZWeakEnemy) {
          obs.alive = false;
          next.enemiesDestroyed += 1;
          return true;
        }
      }
    }

    if (next.skyDiving) {
      if (overlapsStrict(
        next.lane - pCfg.width * 0.5, next.lane + pCfg.width * 0.5,
        playerMinY, playerMaxY,
        playerMinZ, playerMaxZ,
        obsMinX, obsMaxX, obsMinY, obsMaxY, obsMinZ, obsMaxZ
      )) {
        if (
          obs.t === ObstacleType.SkyDiveEnemy ||
          obs.t === ObstacleType.StaticWeakEnemy ||
          obs.t === ObstacleType.MovingZWeakEnemy
        ) {
          obs.alive = false;
          next.enemiesDestroyed += 1;
          return true;
        }
      }
    }

    return false;
  };

  let landedThisStep = false;
  for (const obs of next.obstacles) {
    if (!obs.alive) continue;

    if (tryDestroyWithActiveAttack(obs)) continue;

    if (obs.x !== next.lane) continue;
    const obsMinZ = obs.z - 0.5;
    const obsMaxZ = obs.z + 0.5;
    if (!(playerMaxZ > obsMinZ && playerMinZ < obsMaxZ)) continue;

    const topSurfaceY = obs.y + 1.0;
    const canLandOnTop =
      obs.t === ObstacleType.Wall ||
      obs.t === ObstacleType.DuckableObstacle;

    if (canLandOnTop && prevY >= topSurfaceY - 0.05 && next.y <= topSurfaceY && next.vy <= 0) {
      next.y = topSurfaceY;
      next.vy = 0;
      next.grounded = true;
      next.skyDiving = false;
      landedThisStep = true;
      continue;
    }

    if (obs.t === ObstacleType.DuckableObstacle) {
      const lowerClearance = obs.y + 0.5;
      if (playerMaxY > lowerClearance) {
        if (prevZ <= obsMinZ + 0.05 && next.vy <= 0) {
          next.z = Math.min(next.z, obsMinZ - pCfg.depth * 0.5);
        }
      }
      continue;
    }

    if (obs.t === ObstacleType.FatalDuckableObstacle) {
      const lowerClearance = obs.y + 0.5;
      if (playerMaxY > lowerClearance) {
        next.dead = true;
        return next;
      }
      continue;
    }

    if (obs.t === ObstacleType.Wall) {
      if (prevY >= topSurfaceY - 0.15 && next.y <= topSurfaceY + 0.05 && next.vy <= 0) {
        next.y = topSurfaceY;
        next.vy = 0;
        next.grounded = true;
        next.skyDiving = false;
        landedThisStep = true;
      } else if (playerMaxY >= obs.y && playerMinY < topSurfaceY) {
        next.z = Math.min(next.z, obsMinZ - pCfg.depth * 0.5);
        if (next.skyDiving) {
          next.skyDiving = false;
          next.vy = 0;
        }
      }
      continue;
    }

    if (playerMaxY > obs.y && playerMinY < topSurfaceY) {
      next.dead = true;
      return next;
    }
  }

  if (next.skyDiving && landedThisStep) {
    next.skyDiving = false;
  }

  const r2 = config.pickupRadius * config.pickupRadius;
  for (const col of next.collectibles) {
    if (col.collected) continue;
    const dx = col.x - next.lane;
    const dz = col.z - next.z;
    const yOk =
      col.y >= playerMinY - config.pickupRadius &&
      col.y <= playerMaxY + config.pickupRadius;
    if (yOk && dx * dx + dz * dz <= r2) {
      col.collected = true;
      if (col.kind === "coin") {
        next.coinsCollected += 1;
      } else if (col.kind === "letter" && typeof col.index === "number") {
        if (!next.lettersCollected.includes(col.index)) {
          next.lettersCollected.push(col.index);
        }
      }
    }
  }

  if (next.z >= level.size.z) {
    next.z = level.size.z;
    next.finished = true;
  }

  return next;
}
