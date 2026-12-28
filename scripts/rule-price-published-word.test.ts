import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";

/*
 * 규칙: 업체 · 가격 문장은 '값을 올린 · 가격을 올려 둔 · 올린 값'처럼 '공개한'을 '올린'으로 말하지 않는다 — '값을 올렸다'(인상)로 읽힌다. '공개한'으로 쓴다.
 * 2026-12-11 손님 대화 점검 28차 13: "주식회사 설립 값을 올린 곳은 맨 위 줄의 헬프미 한 곳(…)이에요." — 읽은 사람이 '값을 올린(인상한) 곳'으로 읽었다.
 *   (25차에 부가세 괄호의 '올린 값'도 같은 까닭으로 '부가세 전'이 됐다 — scripts/rule-price-tail-plain.test.ts)
 * 구조: 손님 글이 나오는 곳(업체 · 가격 표 data/providers · 대화 표 data/talk · 문장을 만드는 lib/providers · lib/talk 의 코드 글, 주석 빼고)을 모두 훑는다
 *   + 코드가 만드는 가격 문장(PRICE_SAY · 픽 안내 표)을 실제로 만들어 본다. 실제 AI 0원.
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** '값을 올린 · 가격을 올려 둔 · 금액을 직접 올린 · {value}을 올린 곳 · 올린 값' — '공개한'을 뜻하는 '올리다' */
const RAISED_LOOK = /(?:값|가격|금액|요금|비용)\s*[을를이]?\s*(?:직접\s*)?올(?:린|려)|[을를]\s*올(?:린|려)\s*(?:둔\s*)?곳|올린\s*(?:값|가격|금액)/;
const ROOT = new URL("../", import.meta.url);
const files = (dir: string, ext: RegExp): string[] => readdirSync(new URL(dir, ROOT)).flatMap((name) => {
  const path = `${dir}/${name}`;
  return statSync(new URL(path, ROOT)).isDirectory() ? files(path, ext) : ext.test(name) ? [path] : [];
});
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

async function main() {
  await rule("1) 모양 — '올린 · 올려 둔'(공개) 꼴은 걸리고 '공개한' · 다른 '올리다'는 걸리지 않는다", () => {
    for (const bad of ["주식회사 설립 값을 올린 곳은 맨 위 줄의 헬프미 한 곳이에요.", "가격을 올려 둔 곳은 없었어요.", "가격을 올린 곳이 없어서", "금액은 세무사가 직접 올린 값이라", "{value}을 올린 곳은", "부가세 포함 · 올린 값 11만 2,500원"]) assert.match(bad, RAISED_LOOK, bad);
    for (const good of ["주식회사 설립 값을 공개한 곳은 맨 위 줄의 헬프미 한 곳이에요.", "가격을 공개한 곳은 없었어요.", "부가세 전 112,500원", "서류를 올려 주세요", "올려 둘게요"]) assert.doesNotMatch(good, RAISED_LOOK, good);
  });

  await rule("2) 표 — data/providers · data/talk 의 모든 글에 그 꼴이 없다", () => {
    for (const path of [...files("data/providers", /\.json$/), ...files("data/talk", /\.json$/)]) {
      const hit = readFileSync(new URL(path, ROOT), "utf8").match(RAISED_LOOK);
      assert.ok(!hit, `${path}: …${hit?.[0]}…`);
    }
  });

  await rule("3) 코드 글 — lib/providers · lib/talk 의 글(주석 빼고)에 그 꼴이 없다", () => {
    for (const path of [...files("lib/providers", /\.ts$/), ...files("lib/talk", /\.ts$/)]) {
      const hit = stripComments(readFileSync(new URL(path, ROOT), "utf8")).match(RAISED_LOOK);
      assert.ok(!hit, `${path}: …${hit?.[0]}…`);
    }
  });

  await rule("4) 만든 문장 — 가격 차례 문장 · 픽 안내 표는 '공개한'으로", async () => {
    const { PRICE_SAY } = await import("../lib/providers/tools");
    const made = [
      PRICE_SAY.noneIntro("서울 성수동", "비상주 사무실", ""), PRICE_SAY.noneIntro("", "상표 출원 비용", "찾아줘세무사"),
      PRICE_SAY.none("찾아줘세무사"), PRICE_SAY.none(""), PRICE_SAY.short(2, 2, false, "월", ""), PRICE_SAY.short(3, 2, false, "월", ""),
      PRICE_SAY.widened("대구 수성구", "대구 전체"), PRICE_SAY.widenedIntro("대구 수성구", "대구 전체", "세무 기장료"),
    ];
    for (const text of made) assert.doesNotMatch(text, RAISED_LOOK, text);
    assert.match(PRICE_SAY.none(""), /가격을 공개한 곳이 없었어요/);
    assert.match(PRICE_SAY.widened("대구 수성구", "대구 전체"), /가격을 공개한 곳이 없어서/);
    assert.match(PRICE_SAY.short(2, 2, false, "월", ""), /^값을 공개한 곳은 /);
    assert.equal((PRICE_SAY.noneIntro("서울 성수동", "비상주 사무실", "").match(/공개한 곳/g) ?? []).length, 1, "못 찾은 첫 줄은 '공개한 곳'을 한 번만");
    const pick = JSON.parse(readFileSync(new URL("data/providers/trusted-pick.json", ROOT), "utf8")) as { guide: Record<string, string> };
    assert.match(pick.guide.single ?? "", /^\{value\}을 공개한 곳은 /);
    assert.match(pick.guide.singleBasis ?? "", /비교할 값을 공개한 곳은 /);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-published-word: all rules passed");
}
void main();
