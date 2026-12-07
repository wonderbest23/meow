#!/usr/bin/env node
/*
 * 실측 표(lib/measured/registry.json)와 예전 표(lib/talk/measured.json 등) 맞추기.
 *   node scripts/measured/sync.mjs          다른 곳만 보여 준다(다르면 exit 1)
 *   node scripts/measured/sync.mjs --write  실측 표 값으로 예전 표를 고쳐 쓴다
 * 값은 언제나 registry.json 에서 고친다. 예전 표를 손으로 고치면 scripts/measured-registry.test.ts 가 떨어진다.
 */
import { checkLegacySync, writeLegacy } from "../../lib/measured/index.mjs";

if (process.argv.includes("--write")) {
  const changed = writeLegacy();
  console.log(changed.length ? `고쳐 씀: ${changed.join(", ")}` : "예전 표가 이미 같다");
}
const problems = checkLegacySync();
for (const line of problems) console.log(`다름: ${line}`);
if (problems.length) process.exitCode = 1;
else console.log("실측 표 = 예전 표");
