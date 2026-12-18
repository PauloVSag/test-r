import {
  GlobalConfig,
  LevelDefinition,
  LevelFile,
  ObstacleType,
  WorldDefinition
} from "../sim/types";
import { validateLevel } from "../solver/validator";

export const GENERATOR_VERSION = "0.1.0";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToSeed(id: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function generateLevel(
  world: WorldDefinition,
  allWorlds: WorldDefinition[],
  levelDef: LevelDefinition,
  levelIndex: number,
  config: GlobalConfig
): LevelFile {
  const lanes = levelDef.lanes ?? world.levelDefaults.lanes;
  const height = levelDef.height ?? world.levelDefaults.height;
  const length = levelDef.length ?? world.levelDefaults.length;
  const runSpeed = levelDef.runSpeed ?? world.levelDefaults.runSpeed;
  const movingEnemyDirection =
    levelDef.movingEnemyDirection ?? world.levelDefaults.movingEnemyDirection ?? "TowardPlayer";
  const seed = levelDef.seed ?? hashStringToSeed(`${world.id}:${levelDef.id}`);
  const rng = mulberry32(seed);

  const diffSpec = config.difficultyTable[String(levelDef.difficulty)] ?? config.difficultyTable["0"];
  const leadInZ = Math.max(config.leadInSeconds * runSpeed, 12);
  const finishBufferZ = length - 8;

  const obstacles: LevelFile["obstacles"] = [];
  const collectibles: LevelFile["collectibles"] = [];

  const minGapTiles = Math.max(diffSpec.reactionWindow * runSpeed, 8);
  let cursorZ = leadInZ;
  let idCounter = 1;

  while (cursorZ < finishBufferZ) {
    const lane = Math.floor(rng() * lanes);
    const t = world.id >= 2 && rng() < 0.25 ? ObstacleType.StaticWeakEnemy : ObstacleType.Wall;
    obstacles.push({
      id: idCounter++,
      t,
      x: lane,
      y: 1,
      z: Math.round(cursorZ)
    });

    const coinZ = Math.round((cursorZ + 3.0) / config.collectibleStep) * config.collectibleStep;
    if (coinZ < finishBufferZ) {
      collectibles.push({
        id: idCounter++,
        kind: "coin",
        x: lane,
        y: t === ObstacleType.Wall ? 2.25 : 1.0,
        z: coinZ
      });
    }

    const comboSteps =
      diffSpec.comboMin + Math.floor(rng() * (diffSpec.comboMax - diffSpec.comboMin + 1));
    const extraRest = rng() < 1 / Math.max(comboSteps, 1) ? diffSpec.restGap * runSpeed : 0;
    cursorZ += minGapTiles + extraRest;
  }

  for (let i = 0; i < 4; i++) {
    const frac = (i + 1) / 5;
    const lz = Math.round((leadInZ + (finishBufferZ - leadInZ) * frac) / config.collectibleStep) * config.collectibleStep;
    collectibles.push({
      id: idCounter++,
      kind: "letter",
      x: i % lanes,
      y: 1.0,
      z: lz,
      index: i
    });
  }

  for (const pin of levelDef.pins ?? []) {
    if (pin.type === "sequence" && pin.count && pin.zRange) {
      const [zStart, zEnd] = pin.zRange;
      const span = zEnd - zStart;
      const step = pin.count > 1 ? span / (pin.count - 1) : 0;
      for (let i = 0; i < pin.count; i++) {
        const pz = Math.round(zStart + i * step);
        const px = typeof pin.lane === "number" ? pin.lane : Math.floor(rng() * lanes);
        obstacles.push({
          id: idCounter++,
          t: ObstacleType.Wall,
          x: px,
          y: 1,
          z: pz
        });
      }
    } else if (pin.type === "segment" && pin.obstacles && typeof pin.z === "number") {
      for (const item of pin.obstacles) {
        obstacles.push({
          id: idCounter++,
          t: item.t,
          x: item.x,
          y: item.y,
          z: pin.z + item.dz
        });
      }
    } else if (pin.type === "collectible" && typeof pin.x === "number" && typeof pin.y === "number" && typeof pin.z === "number") {
      collectibles.push({
        id: idCounter++,
        kind: pin.kind ?? "coin",
        x: pin.x,
        y: pin.y,
        z: pin.z,
        index: pin.index
      });
    }
  }

  obstacles.sort((a, b) => a.z - b.z);
  collectibles.sort((a, b) => a.z - b.z);

  const levelFile: LevelFile = {
    version: 1,
    id: levelDef.id,
    world: world.id,
    index: levelIndex,
    difficulty: levelDef.difficulty,
    size: { x: lanes, y: height, z: length },
    runSpeed,
    seed,
    generatorVersion: GENERATOR_VERSION,
    worldFileVersion: world.version,
    physicsVersion: config.physicsVersion,
    movingEnemyDirection,
    coinMedalTarget: levelDef.coinMedalTarget,
    obstacles,
    collectibles
  };

  const report = validateLevel(levelFile, config, allWorlds, levelDef.pins, levelDef.featureFocus);
  levelFile.validation = report;

  if (!report.passed) {
    throw new Error(
      `Level ${levelFile.id} failed validation (minReactionMs=${report.minReactionMs}ms, warnings=${report.warnings.join("; ")})`
    );
  }

  return levelFile;
}
