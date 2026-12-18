import fs from "node:fs";
import path from "node:path";
import globalConfig from "../../config/global.config.json";
import world01 from "../../config/world_01.json";
import { GlobalConfig, WorldDefinition } from "../sim/types";
import { generateLevel } from "./generator";

const outDir = path.resolve("levels");
fs.mkdirSync(outDir, { recursive: true });

const config = globalConfig as GlobalConfig;
const worlds = [world01 as WorldDefinition];

for (const world of worlds) {
  world.levels.forEach((lvlDef, idx) => {
    const levelFile = generateLevel(world, worlds, lvlDef, idx + 1, config);
    const outPath = path.join(outDir, `${levelFile.id}.level.json`);
    fs.writeFileSync(outPath, JSON.stringify(levelFile, null, 2));
    console.log(`Generated & validated ${outPath} (minReaction=${levelFile.validation?.minReactionMs}ms)`);
  });
}
