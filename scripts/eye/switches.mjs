/*
 * 운영의 기능 스위치를 셸 export 줄로 적는다(scripts/eye/preview.sh).
 * 스위치 한 표(ops/feature-switches.ts)의 on · secret-on 은 켜고, 일부러 꺼 둔 것(owner · contract · worker · skeleton)은 끈다.
 * secret(열쇠가 있어야 켜지는 것)은 코드만으로 운영 상태를 모르므로 미리보기 값 그대로 둔다. 값은 운영 설정(wrangler.jsonc vars)을 따른다.
 * 화면 점검의 지문(look.mjs)도 같은 표를 읽는다 — 꺼 둔 기능을 켜기만 하는 PR 도 점검을 지나게(settingLines).
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
export const VARS = "wrangler.jsonc", ROWS = "ops/feature-switches.ts";
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const parse = (varsText, rowsText) => {
  const { config, error } = ts.parseConfigFileTextToJson(VARS, varsText);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  return { vars: config.vars ?? {}, rows: [...rowsText.matchAll(/\{ env: "([A-Z0-9_]+)", state: "([a-z-]+)"(?:, what: "([^"]*)")?/g)].map(([, name, state, what = ""]) => ({ name, state, what })) };
};
/** 운영 설정을 한 줄씩 — 스위치마다 상태 · 값 · 하는 일, 그 밖의 값은 이름과 값 */
export function settingLines(varsText = read(VARS), rowsText = read(ROWS)) {
  const { vars, rows } = parse(varsText, rowsText);
  const written = rowsText.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").match(/\benv: "/g)?.length ?? 0;
  if (written !== rows.length) throw new Error(`스위치 표 ${written}줄 가운데 ${rows.length}줄만 읽었다 — 줄 모양은 { env: "…", state: "…", what: "…" }`);
  const named = new Set(rows.map((one) => one.name));
  return [...rows.map(({ name, state, what }) => `${name} ${state}${name in vars ? ` = ${vars[name]}` : ""} — ${what}`), ...Object.entries(vars).filter(([name]) => !named.has(name)).map(([name, value]) => `${name} = ${JSON.stringify(value)}`)].sort();
}

if (process.argv[1]?.endsWith("eye/switches.mjs")) {
  const { vars, rows } = parse(read(VARS), read(ROWS));
  if (rows.length < 40) throw new Error(`스위치 표를 읽지 못함(${rows.length}줄)`);
  /* 돈이 오가는 것과 바깥으로 나가는 것은 미리보기에서 켜지 않는다 */
  const never = new Set(["PAYMENTS_ENABLED", "CUSTOMER_SMS_ENABLED"]);
  for (const { name, state } of rows) {
    if (never.has(name)) continue;
    const value = String(vars[name] ?? "1");
    if (["on", "secret-on"].includes(state) && /^[\w.-]+$/.test(value)) console.log(`export ${name}=${value}`);
    if (["owner", "contract", "worker", "skeleton"].includes(state)) console.log(`export ${name}=0`);
  }
  /* 손님에게 보이는 판매자 정보(공개 값) — 없으면 약관 · 결제 화면이 '준비 중'으로 나와 손님이 보는 화면과 달라진다 */
  for (const [name, value] of Object.entries(vars)) if (/^PLATFORM_/.test(name) && typeof value === "string") console.log(`export ${name}='${value.replaceAll("'", "'\\''")}'`);
}
