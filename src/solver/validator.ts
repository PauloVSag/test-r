import { createInitialSimState, stepSimulation } from "../sim/simulation";
import {
  ActionType,
  GlobalConfig,
  LevelFile,
  PinSpec,
  SimInputFrame,
  ValidationReport,
  WorldDefinition
} from "../sim/types";

export const SOLVER_VERSION = "0.1.0";

export function computeUnlockedActions(worlds: WorldDefinition[], worldId: number): Set<ActionType> {
  const set = new Set<ActionType>();
  for (const w of worlds.sort((a, b) => a.id - b.id)) {
    if (w.id <= worldId) {
      for (const act of w.newActions) set.add(act);
    }
  }
  return set;
}

export function validateLevel(
  level: LevelFile,
  config: GlobalConfig,
  worlds: WorldDefinition[],
  pins: PinSpec[] = [],
  featureFocus?: { action: ActionType; minUses: number }
): ValidationReport {
  const unlocked = computeUnlockedActions(worlds, level.world);
  const warnings: string[] = [];

  for (const pin of pins) {
    if (pin.action && !unlocked.has(pin.action)) {
      return {
        passed: false,
        minReactionMs: 0,
        solverVersion: SOLVER_VERSION,
        requiredActionCounts: {},
        medalsAchievable: { coin: false, letter: false, enemy: false, everything: false },
        warnings: [`Pin action ${pin.action} not unlocked in world ${level.world}`]
      };
    }
    if (pin.zRange && pin.zRange[1] > level.size.z) {
      return {
        passed: false,
        minReactionMs: 0,
        solverVersion: SOLVER_VERSION,
        requiredActionCounts: {},
        medalsAchievable: { coin: false, letter: false, enemy: false, everything: false },
        warnings: [`Pin zRange [${pin.zRange[0]}, ${pin.zRange[1]}] exceeds level length ${level.size.z}`]
      };
    }
  }

  let state = createInitialSimState(level, config);
  const maxTicks = Math.ceil((level.size.z / Math.max(level.runSpeed, 0.1)) / config.fixedTimestep) + 120;
  const actionTimestamps: Array<{ time: number; action: ActionType }> = [];
  const requiredActionCounts: Partial<Record<ActionType, number>> = {};

  const recordAction = (act: ActionType) => {
    actionTimestamps.push({ time: state.time, action: act });
    requiredActionCounts[act] = (requiredActionCounts[act] ?? 0) + 1;
  };

  const diffSpec = config.difficultyTable[String(level.difficulty)] ?? config.difficultyTable["0"];
  const minActionGap =
    level.difficulty <= 2
      ? Math.max(config.minHumanReaction, diffSpec.reactionWindow)
      : config.minHumanReaction;
  let lastActionTime = -Infinity;

  const canEmitAction = () => state.time - lastActionTime >= minActionGap;
  const recordAction = (act: ActionType) => {
    lastActionTime = state.time;
    actionTimestamps.push({ time: state.time, action: act });
    requiredActionCounts[act] = (requiredActionCounts[act] ?? 0) + 1;
  };
  
  for (let i = 0; i < maxTicks && !state.dead && !state.finished; i++) {
    const frame: SimInputFrame = {};

    const upcomingThreat = state.obstacles.find(
      (o) => o.alive && o.x === state.lane && o.z - state.z > 0.4 && o.z - state.z < 3.2
    );

    if (upcomingThreat && state.grounded && unlocked.has("Jump")) {
      frame.jumpPressed = true;
      recordAction("Jump");
    } else {
      const targetCol = state.collectibles.find(
        (c) => !c.collected && c.z - state.z > 0 && c.z - state.z < 5.0 && Math.abs(c.x - state.lane) >= 0.75
      );
      if (targetCol && state.laneCooldownTimer <= 0) {
        if (targetCol.x < state.lane && unlocked.has("LaneLeft")) {
          frame.laneLeft = true;
          recordAction("LaneLeft");
        } else if (targetCol.x > state.lane && unlocked.has("LaneRight")) {
          frame.laneRight = true;
          recordAction("LaneRight");
        }
      }
    }

    state = stepSimulation(state, frame, level, config, unlocked);
  }

  let minGapSeconds = Infinity;
  for (let i = 1; i < actionTimestamps.length; i++) {
    const gap = actionTimestamps[i].time - actionTimestamps[i - 1].time;
    if (gap > 0 && gap < minGapSeconds) {
      minGapSeconds = gap;
    }
  }
  if (!Number.isFinite(minGapSeconds)) minGapSeconds = 9.99;

  const diffSpec = config.difficultyTable[String(level.difficulty)] ?? config.difficultyTable["0"];
  const floorPass = minGapSeconds >= config.minHumanReaction;
  const comfortPass =
    level.difficulty <= 2 ? minGapSeconds >= diffSpec.reactionWindow : floorPass;

  if (featureFocus) {
    const used = requiredActionCounts[featureFocus.action] ?? 0;
    if (used < featureFocus.minUses) {
      warnings.push(
        `featureFocus ${featureFocus.action} used ${used} times (expected >= ${featureFocus.minUses})`
      );
    }
  }

  const totalEnemies = level.obstacles.filter((o) =>
    [5, 6, 7, 8].includes(o.t)
  ).length;

  const coinOk = state.coinsCollected >= level.coinMedalTarget;
  const letterOk = state.lettersCollected.length >= 4;
  const enemyOk = totalEnemies === 0 || state.enemiesDestroyed >= totalEnemies;
  const everythingOk = coinOk && letterOk && enemyOk;

  const passed = Boolean(state.finished && !state.dead && floorPass && comfortPass && enemyOk);

  return {
    passed,
    minReactionMs: Math.round(minGapSeconds * 1000),
    solverVersion: SOLVER_VERSION,
    requiredActionCounts,
    medalsAchievable: {
      coin: coinOk,
      letter: letterOk,
      enemy: enemyOk,
      everything: everythingOk
    },
    warnings
  };
}
