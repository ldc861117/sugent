#!/usr/bin/env node
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startSugentDesktopBridgeServer } from "../sugent/antigravity-desktop-bridge.js";

export async function runAntigravityDesktopSidecarMain(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = os.homedir(),
): Promise<{ port: number; stateFilePath: string; close: () => Promise<void> }> {
  const started = await startSugentDesktopBridgeServer({ homeDir, env });
  console.log(
    `[sugent-desktop-bridge] listening on 127.0.0.1:${started.port}, state=${started.stateFilePath}`,
  );
  return started;
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  runAntigravityDesktopSidecarMain()
    .then((started) => {
      const stop = () => {
        void started.close().finally(() => process.exit(0));
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
    })
    .catch((err) => {
      console.error(`[sugent-desktop-bridge] ${(err as Error).message}`);
      process.exit(1);
    });
}
