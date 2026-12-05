import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { ENTRIES } from "../lib/measured/index.mjs";
import { BASELINE_FILE, ID_BASELINE_FILE, KNOWN_MISMATCH_FILE, idLists, LOOSE_BASELINE_FILE, TEXT_ONLY_BASELINE_FILE, UNREAD_BASELINE_FILE, analyze, countGrowth, growth, looseOf, report, shrink } from "./measured/coverage.mjs";

/*
 * 실측 표 확인 범위 — 2026-12-05 사장님 규칙(한 번 잰 값으로 자동 확인 · 고친다)을 PR 마다 지킨다.
 *   1) 지금 빈 곳 목록을 보여 준다: 아무 자동 시험도 읽지 않는 잰 값(화면별) · 표 대신 숫자를 직접 적은 시험
 *      — 지금 있는 빈 곳으로는 떨어지지 않는다
 *   2) 표 대신 숫자를 직접 적는 일이 새로 생기면 떨어진다(기준선 scripts/measured/hardcoded-baseline.json 보다 늘면).
 *      새 시험은 mv("talk/frame.button") 처럼 lib/measured/index.mjs 로 표에서 읽는다.
 *      숫자를 표 읽기로 바꿔 줄었으면 node scripts/measured/coverage.mjs --update-baseline 으로 기준선을 낮춘다.
 *   2-b) 숫자 직접 적기가 기준선보다 줄었는데 기준선을 그대로 두면 떨어진다 — 기준선은 내려가기만 한다(줄어든 만큼 --update-baseline)
 *   3) 시험이 표에 없는 id 를 읽으면 떨어진다
 *   4) 아무도 읽지 않는 잰 값이 화면별로 늘면 떨어진다(scripts/measured/unread-baseline.json) — 새 표 줄은 읽는 시험(where · mv)과 같이 들어온다
 *   5) 글만 맞춰 보는(text-only, 실제 크롬 아님) 값이 화면별로 늘면 떨어진다(text-only-baseline.json) — 새 값은 where 를 적어 실제 크롬에서
 *   6) 화면 규칙의 느슨한 단언(잰 값을 >= · > 로 견주기)이 파일별로 늘면 떨어진다(loose-baseline.json) — 같다로 견주고 오차는 lib/measured TOLERANCE.
 *      정말 범위인 줄은 끝에 // 범위: 까닭
 *   7) intended · unmeasured 줄이 늘거나 where 줄이 빠지면 떨어진다(id-baseline.json) — 빠져나갈 길을 막는다. main 과 기준선의 차이를 보여 준다
 *   8) 알려진 불일치(known-mismatches.json): 줄마다 정본 · 잰 값 · where(없으면 noWhere 까닭) — main 보다 늘면 떨어진다(줄기만 한다)
 *   줄면 node scripts/measured/coverage.mjs --update-baseline 으로 기준선을 낮춘다(2026-12-05 감사 ④-5 · ④-10)
 */
const result = analyze();
console.log(report(result));
const baseline = JSON.parse(readFileSync(new URL(`../${BASELINE_FILE}`, import.meta.url), "utf8")) as Record<string, Record<string, number>>;
const failures: string[] = [];

const grown = growth(result.hardcoded, baseline);
if (grown.length) {
  failures.push("hardcoded");
  console.log(`FAIL 2) 시험에 참고 앱 값을 숫자로 새로 적었다 — mv("id") 로 실측 표에서 읽는다(lib/measured/index.mjs):\n     ${grown.slice(0, 20).join("\n     ")}`);
} else console.log("ok   2) 표 대신 숫자를 직접 적는 일이 늘지 않았다");
const shrunk = shrink(result.hardcoded, baseline);
if (shrunk.length) {
  failures.push("baseline-high");
  console.log(`FAIL 2-b) 숫자 직접 적기가 줄었는데 기준선이 그대로다 — node scripts/measured/coverage.mjs --update-baseline 으로 낮춘다(다시 늘 틈을 남기지 않게):\n     ${shrunk.slice(0, 20).join("\n     ")}`);
} else console.log("ok   2-b) 기준선 = 지금 숫자(줄어든 만큼 낮춰져 있다)");
// 스스로 시험: 줄었는데 기준선이 그대로면 잡는다
if (shrink({ "a.mjs": { "#000000": 2 } }, { "a.mjs": { "#000000": 3 } }).length !== 1 || shrink({}, { "a.mjs": { "27.4px": 2 } }).length !== 1) { failures.push("shrink-self"); console.log("FAIL 2-b) 줄어든 기준선을 못 잡는다"); }

if (result.unknownIds.length) {
  failures.push("unknown");
  console.log(`FAIL 3) 표에 없는 id 를 읽는다: ${result.unknownIds.join(", ")}`);
} else console.log("ok   3) 시험이 읽는 id 는 모두 표에 있다");

const base = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")) as Record<string, number>;
for (const [n, name, now, file, how] of [
  ["4", "아무도 읽지 않는 잰 값", result.unreadByScreen, UNREAD_BASELINE_FILE, "새 표 줄에 where 를 적거나 mv(\"id\") 로 읽는 시험을 같이 넣는다"],
  ["5", "글만 맞춰 보는(text-only) 값", result.textOnlyByScreen, TEXT_ONLY_BASELINE_FILE, "그 줄에 where 를 적어 실제 크롬에서 잰다(scripts/ui-rules.d/registry-driven.mjs)"],
  ["6", "화면 규칙의 느슨한 단언(>= · >)", result.loose, LOOSE_BASELINE_FILE, "같다로 견준다(오차는 lib/measured TOLERANCE) · 정말 범위면 줄 끝에 // 범위: 까닭"],
] as const) {
  const up = countGrowth(now, base(file));
  if (up.length) { failures.push(`grow-${n}`); console.log(`FAIL ${n}) ${name}이 늘었다 — ${how}:\n     ${up.slice(0, 20).join("\n     ")}`); }
  else console.log(`ok   ${n}) ${name}이 늘지 않았다(${Object.values(now).reduce((a, b) => a + b, 0)})`);
}

// 6-b) 느슨한 단언 세기 스스로 시험 — < 도 세고, for 머리는 빼고, '// 범위:' 는 같은 화면 실측 id 만 받는다
{
  const R = "scripts/ui-rules-x.mjs";
  const cases: [string, number][] = [
    ["if (x < 50) out.push(1);", 1],
    ["if (Math.abs(x - 44) < 4) out.push(1);", 1],
    ["if (a >= b && c <= d) out.push(1);", 2],
    ["for (let i = 0; i < n; i++) {}", 0],
    ["const f = (a) => a;", 0],
    [`mv("doc10/12-24/picture.width"); if (w > 1) out.push(1); // 범위: doc10/12-24/picture.width`, 0],
    [`mv("doc10/12-24/picture.width"); if (w > 1) out.push(1); // 범위: doc11/9/qrCard.widthWide`, 1],
    [`if (w > 1) out.push(1); // 범위: 없는/id`, 1],
  ];
  const bad = cases.filter(([src, want]) => looseOf(R, src) !== want).map(([src, want]) => `${src} → ${looseOf(R, src)}(기대 ${want})`);
  // where 폭 좁힘은 whereAt 차이로 잡힌다
  const now = idLists();
  const some = now.whereAt.find((k) => k.endsWith("@375"))!;
  if (!some || now.whereAt.filter((k) => k !== some).includes(some)) bad.push("whereAt 이 폭마다 한 줄이 아니다");
  if (bad.length) { failures.push("loose-self"); console.log(`FAIL 6-b) 느슨한 단언 세기:\n     ${bad.join("\n     ")}`); }
  else console.log("ok   6-b) 느슨한 단언 세기 — < 도 셈 · for 머리 뺌 · '// 범위:' 는 같은 화면 실측 id 만 · where 폭은 id@폭으로 기준선");
}

// 7) 빠져나갈 길 — intended · unmeasured 를 늘리거나 where 를 빼려면 기준선 파일을 같이 고쳐야 한다
const atMain = (file: string) => { try { return JSON.parse(execFileSync("git", ["show", `origin/main:${file}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; } };
{
  const now = idLists(), was = JSON.parse(readFileSync(new URL(`../${ID_BASELINE_FILE}`, import.meta.url), "utf8")) as ReturnType<typeof idLists>;
  const added = (k: "intended" | "unmeasured") => now[k].filter((id) => !was[k].includes(id));
  const bad = [...added("intended").map((id) => `intended 더함 ${id}`), ...added("unmeasured").map((id) => `unmeasured 더함 ${id}`), ...was.where.filter((id) => !now.where.includes(id)).map((id) => `where 뺌 ${id}`), ...(was.whereAt ?? []).filter((k) => !now.whereAt.includes(k) && now.where.includes(k.split("@")[0])).map((k) => `where 폭 좁힘 ${k}`)];
  if (bad.length) { failures.push("ids"); console.log(`FAIL 7) 기준선(${ID_BASELINE_FILE}) 없이 빠져나갈 길을 늘렸다 — 정말이면 기준선을 같이 고친다:\n     ${bad.slice(0, 20).join("\n     ")}`); }
  else console.log(`ok   7) intended ${now.intended.length} · unmeasured ${now.unmeasured.length} · where ${now.where.length} — 기준선 안`);
  const main = atMain(ID_BASELINE_FILE) as ReturnType<typeof idLists> | null;
  if (main) {
    const narrowed = (main.whereAt ?? []).filter((k) => !was.whereAt.includes(k)).map((k) => `-where 폭 ${k}`);
    const diff = [...narrowed, ...was.intended.filter((id) => !main.intended.includes(id)).map((id) => `+intended ${id}`), ...was.unmeasured.filter((id) => !main.unmeasured.includes(id)).map((id) => `+unmeasured ${id}`), ...main.where.filter((id) => !was.where.includes(id)).map((id) => `-where ${id}`)];
    console.log(diff.length ? `     main 보다 기준선이 넓어짐(검토할 것):\n     ${diff.join("\n     ")}` : "     main 과 견줘 기준선이 넓어지지 않았다");
  } else console.log("     main 에 기준선이 아직 없다(이 PR 이 처음 만든다) — main 과 견주기는 다음 PR 부터");
}

// 8) 알려진 불일치 — 정본이지만 아직 코드가 다른 줄. 줄기만 한다
{
  const known = (JSON.parse(readFileSync(new URL(`../${KNOWN_MISMATCH_FILE}`, import.meta.url), "utf8")) as { rows: Record<string, { value: unknown; code: unknown; fixIn: string; noWhere?: string }> }).rows;
  const bad: string[] = [];
  for (const [id, row] of Object.entries(known)) {
    const e = ENTRIES.find((x) => x.id === id);
    if (!e) { bad.push(`표에 없는 id ${id}`); continue; }
    if (e.supersededBy || (e.unmeasured && !Array.isArray(e.range)) || e.intended) bad.push(`${id} 정본 · 잰 값이 아니다(알려진 불일치는 정본으로 정한 줄만)`);
    if (JSON.stringify(e.value) !== JSON.stringify(row.value)) bad.push(`${id} 목록 값 ${JSON.stringify(row.value)} ≠ 표 값 ${JSON.stringify(e.value)}`);
    if (!e.where && !(row.noWhere && row.noWhere.length > 8)) bad.push(`${id} where 도 noWhere 까닭도 없다`);
    if (!row.fixIn || row.fixIn.length < 6) bad.push(`${id} 언제 고치는지(fixIn) 없음`);
  }
  const main = atMain(KNOWN_MISMATCH_FILE) as { rows: Record<string, unknown> } | null;
  if (main) for (const id of Object.keys(known)) if (!main.rows[id]) bad.push(`main 보다 늘었다: ${id} — 알려진 불일치는 줄기만 한다(코드를 고친다)`);
  if (bad.length) { failures.push("known"); console.log(`FAIL 8) 알려진 불일치 목록:\n     ${bad.join("\n     ")}`); }
  else console.log(`ok   8) 알려진 불일치 ${Object.keys(known).length}줄 — 모두 정본 · where(또는 까닭)${main ? " · main 보다 늘지 않음" : " · main 에 아직 없음(이 PR 이 처음)"}`);
}

if (result.files.length < 30 || result.checked < 500) {
  failures.push("scan");
  console.log(`FAIL 1) 시험 파일 ${result.files.length}개 · 읽는 값 ${result.checked} — 셈 도구가 시험을 못 찾는다`);
} else console.log(`ok   1) 시험 파일 ${result.files.length}개를 셌다 · 잰 값 ${result.measured} 중 ${result.checked} 를 시험이 읽는다`);

if (failures.length) process.exitCode = 1;
