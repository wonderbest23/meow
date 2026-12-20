/*
 * 화면 규칙(scripts/ui-rules.d)이 앱 값(금액 꼴 · 줄 폭 …)을 쓸 때 — 앱 코드를 글로 읽어 정규식으로 뽑지 않고, 그 모듈을 불러 내보낸 값을 받는다.
 *   2026-12-20 PR #961: lib/client/amount-highlight.ts 의 금액 꼴을 /…/g 글자 그대로에서 new RegExp(…) 로 바꾸자, key-values.mjs 가 글로 읽던 꼴이 빈 글이 되어
 *   굵게가 멀쩡한 말풍선 60칸을 위반으로 셌다. 앱 코드의 모양이 바뀌어도 검사가 앱과 같은 값을 쓰게 한다.
 *   화면 규칙은 tsx 없이 node 로 돈다(.github/workflows/pr-checks.yml) — 앱 모듈은 JSON · 확장자 없는 경로를 가져오므로 tsx 를 붙인 node 를 한 번 따로 띄워 값만 받는다.
 *   규칙 시험: scripts/rule-key-values.test.ts 9
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** 앱 모듈(저장소 뿌리에서의 경로)이 내보낸 값들 — JSON 으로 옮길 수 있는 값만(정규식은 .source 글로 내보낸다). 못 읽으면 던진다 */
export function appValues(path, names) {
  const href = new URL(`../${path}`, import.meta.url).href;
  const script = `const m = await import(${JSON.stringify(href)}); process.stdout.write(JSON.stringify(Object.fromEntries(${JSON.stringify(names)}.map((name) => [name, m[name] ?? null]))));`;
  const out = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { cwd: ROOT, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });
  const values = JSON.parse(out);
  for (const name of names) if (values[name] === null || values[name] === undefined || values[name] === "") throw new Error(`${path} 의 ${name} 을 못 읽음`);
  return values;
}
