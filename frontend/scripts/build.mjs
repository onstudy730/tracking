import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/assets", { recursive: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc"], { stdio: "inherit" });
copyFileSync("src/index.html", "dist/index.html");
copyFileSync("src/styles.css", "dist/assets/styles.css");
cpSync("vendor", "dist/assets", { recursive: true });
