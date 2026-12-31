#!/usr/bin/env node
/**
 * dist/를 똑바로-v{version}.zip으로 패키징한다. (GitHub Release 아티팩트용)
 */
import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8"));
const dist = new URL("../dist/", import.meta.url).pathname;

if (!existsSync(dist)) {
  console.error("dist/ 없음 — 먼저 `pnpm build`를 실행하세요.");
  process.exit(1);
}

const out = `ttokbaro-v${pkg.version}.zip`;
execSync(`cd "${dist}" && zip -r "../${out}" . -x ".*"`, { stdio: "inherit" });
console.log(`OK: ${out}`);
