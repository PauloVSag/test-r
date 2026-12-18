export type ActionType =
  | "LaneLeft"
  | "LaneRight"
  | "Jump"
  | "Duck"
  | "Attack"
  | "ChargedAttackRelease"
  | "SkyDive";

export enum ObstacleType {
  Wall = 1,
  DuckableObstacle = 2,
  FatalDuckableObstacle = 3,
  Spikes = 4,
  StaticWeakEnemy = 5,
  MovingZWeakEnemy = 6,
  StrongEnemy = 7,
  SkyDiveEnemy = 8
}

export interface ObstacleInstance {
  id: number;
  t: ObstacleType;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  baseZ: number;
  patrolPhase: number;
}

export interface CollectibleInstance {
  id: number;
  kind: "coin" | "letter";
  x: number;
  y: number;
  z: number;
  index?: number;
  collected: boolean;
}

export interface DifficultySpec {
  reactionWindow: number;
  comboMin: number;
  comboMax: number;
  restGap: number;
}

export interface GlobalConfig {
  physicsVersion: number;
  fixedTimestep: number;
  inputBufferSeconds: number;
  leadInSeconds: number;
  pickupRadius: number;
  collectibleStep: number;
  minHumanReaction: number;
  player: {
    width: number;
    depth: number;
    height: number;
    duckHeight: number;
    laneCooldown: number;
    singleJumpApexDelta: number;
    singleJumpDuration: number;
    doubleJumpApexDelta: number;
    duckDuration: number;
    attackHalfExtents: [number, number, number];
    attackDuration: number;
    attackCooldown: number;
    chargedHalfExtents: [number, number, number];
    chargeDuration: number;
    chargedActiveDuration: number;
    skyDiveSpeed: number;
  };
  movingEnemy: {
    speed: number;
    patrolRange: number;
  };
  difficultyTable: Record<string, DifficultySpec>;
}

export interface PinSpec {
  type: "sequence" | "segment" | "collectible";
  action?: ActionType;
  count?: number;
  zRange?: [number, number];
  lane?: number | "any";
  z?: number;
  x?: number;
  y?: number;
  kind?: "coin" | "letter";
  index?: number;
  obstacles?: Array<{ t: ObstacleType; x: number; y: number; dz: number }>;
}

export interface LevelDefinition {
  id: string;
  difficulty: number;
  lanes?: number;
  height?: number;
  length?: number;
  runSpeed?: number;
  seed?: number;
  coinMedalTarget: number;
  movingEnemyDirection?: "TowardPlayer" | "AwayFromPlayer";
  featureFocus?: { action: ActionType; minUses: number };
  pins?: PinSpec[];
}

export interface WorldDefinition {
  version: number;
  id: number;
  name: string;
  theme: string;
  newActions: ActionType[];
  levelDefaults: {
    lanes: number;
    height: number;
    length: number;
    runSpeed: number;
    movingEnemyDirection?: "TowardPlayer" | "AwayFromPlayer";
  };
  levels: LevelDefinition[];
}

export interface ValidationReport {
  passed: boolean;
  minReactionMs: number;
  solverVersion: string;
  requiredActionCounts: Partial<Record<ActionType, number>>;
  medalsAchievable: {
    coin: boolean;
    letter: boolean;
    enemy: boolean;
    everything: boolean;
  };
  warnings: string[];
}

export interface LevelFile {
  version: number;
  id: string;
  world: number;
  index: number;
  difficulty: number;
  size: { x: number; y: number; z: number };
  runSpeed: number;
  seed: number;
  generatorVersion: string;
  worldFileVersion: number;
  physicsVersion: number;
  movingEnemyDirection: "TowardPlayer" | "AwayFromPlayer";
  coinMedalTarget: number;
  obstacles: Array<{ id?: number; t: ObstacleType; x: number; y: number; z: number }>;
  collectibles: Array<{ id?: number; kind: "coin" | "letter"; x: number; y: number; z: number; index?: number }>;
  validation?: ValidationReport;
}

export interface SimInputFrame {
  laneLeft?: boolean;
  laneRight?: boolean;
  jumpPressed?: boolean;
  duckPressed?: boolean;
  attackPressed?: boolean;
  chargeHeld?: boolean;
  chargeReleased?: boolean;
}

export interface SimState {
  tick: number;
  time: number;
  lane: number;
  y: number;
  vy: number;
  z: number;
  grounded: boolean;
  laneCooldownTimer: number;
  duckTimer: number;
  skyDiving: boolean;
  attackTimer: number;
  attackCooldownTimer: number;
  charging: boolean;
  chargeTimer: number;
  chargedReady: boolean;
  chargedActiveTimer: number;
  bufferedAction: ActionType | null;
  bufferTimer: number;
  coinsCollected: number;
  lettersCollected: number[];
  enemiesDestroyed: number;
  dead: boolean;
  finished: boolean;
  obstacles: ObstacleInstance[];
  collectibles: CollectibleInstance[];
}
