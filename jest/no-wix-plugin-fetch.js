// Preloaded (`node --require`) into a process that must fetch none of the Wix plugin's files, the
// iOS extension's engine's bundle (src/__tests__/extension-engine.test.ts): running
// scripts/wix-plugin.js there throws, whatever files are there already, online or not.
const childProcess = require("node:child_process");
const path = require("node:path");

const SCRIPT = path.join(__dirname, "..", "scripts", "wix-plugin.js");
const { spawnSync } = childProcess;

childProcess.spawnSync = (...args) => {
  if (Array.isArray(args[1]) && args[1].includes(SCRIPT)) {
    throw new Error("The Wix plugin's files were fetched for a bundle that holds none of them.");
  }
  return spawnSync(...args);
};
