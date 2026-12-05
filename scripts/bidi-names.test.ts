import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 이름 속 숨은 방향 글자 — 명세 05 ② R-SHARE-2(저장소 밖 20 작업표 05-L119 · L429).
 * 근거(참고 앱 코드 사실, 명세 05 §4): 남이 보낸 파일 안내에서 이름의 양방향 제어 문자
 *   U+200E · U+202A~U+202E · U+2066~U+2069 · U+061C 를 걸러 낸 뒤 보여 준다 — 이름으로 파일 확장자를 속이는 수법('보고서‮fdp.exe' → '보고서exe.pdf' 처럼 보임) 방지.
 *   1) 지우는 글자  위 목록 그대로 지우고, 한글 · 영문 · 숫자 · 이모지 · 다른 글자는 그대로 둔다
 *   2) 파일 이름    파일 이름을 만드는 함수(safeFileName 이라는 이름의 함수 전부)는 방향 글자를 지운다 — 새로 생겨도 이 시험이 찾는다
 *   3) 사람 이름    사람 탭 이름은 저장할 때도 · 예전 저장본을 읽을 때도 지운다
 *   4) 보관함 이름  보관함 파일 · 미디어 줄의 이름(사업 이름에서 나옴)도 지운다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("..", import.meta.url).pathname;
const SPOOF = "보고서‮fdp.exe";
const CONTROLS = ["‎", "‪", "‫", "‬", "‭", "‮", "⁦", "⁧", "⁨", "⁩", "؜"];
const hasControl = (text: string) => CONTROLS.some((char) => text.includes(char));
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    if (statSync(join(root, path)).isDirectory()) sources(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

async function main() {
  await rule("1) 참고 앱 목록의 방향 글자만 지운다", async () => {
    // 규칙 표: connections-bidi-names
    const { stripBidiControls, BIDI_CONTROLS } = await import("../lib/text/bidi");
    assert.deepEqual([...BIDI_CONTROLS].sort(), [...CONTROLS].sort(), "명세 05 §4 목록 그대로");
    assert.equal(stripBidiControls(SPOOF), "보고서fdp.exe");
    assert.equal(stripBidiControls(CONTROLS.join("") + "김민수"), "김민수");
    for (const keep of ["김민수", "Kim Minsu 02", "카페 ☕️ 1호점", "مرحبا", "שלום"]) assert.equal(stripBidiControls(keep), keep, `그대로 — ${keep}`);
  });

  await rule("2) 파일 이름을 만드는 함수(safeFileName)는 모두 방향 글자를 지운다", async () => {
    const files = [...sources("lib"), ...sources("app")].filter((path) => /\bsafeFileName\b/.test(readFileSync(join(root, path), "utf8")));
    const defining = files.filter((path) => /(function safeFileName|const safeFileName\s*=)/.test(readFileSync(join(root, path), "utf8")));
    assert.ok(defining.length >= 3, `찾은 정의 ${defining.join(", ")}`);
    for (const path of defining) {
      const text = readFileSync(join(root, path), "utf8");
      const body = text.slice(text.search(/(function safeFileName|const safeFileName\s*=)/)).split("\n").slice(0, 4).join("\n");
      assert.match(body, /stripBidiControls\(/, `${path} 의 safeFileName 이 방향 글자를 지우지 않는다`);
    }
    const { safeFileName } = await import("../lib/work/make");
    assert.ok(!hasControl(safeFileName(SPOOF)), "서류 묶음 안 파일 이름");
  });

  await rule("3) 사람 이름 — 저장할 때 · 예전 저장본을 읽을 때 지운다", async () => {
    const { addPerson, readPeople, PEOPLE_KEY } = await import("../lib/people/store");
    const memory = new Map<string, string>();
    const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); } };
    const added = addPerson(storage, { name: `거래처${"‮"}gpj.exe`, group: "partner" });
    assert.ok(added && !hasControl(added.name), `저장 — ${JSON.stringify(added?.name)}`);
    memory.set(PEOPLE_KEY, JSON.stringify([{ id: "p_old", name: `직원⁦이름⁩`, group: "staff", at: 1 }]));
    const old = readPeople(storage);
    assert.equal(old.length, 1); assert.equal(old[0].name, "직원이름", "예전 저장본도 읽을 때 지운다");
    assert.equal(addPerson(storage, { name: "‮‬", group: "staff" }), null, "방향 글자만 있는 이름은 빈 이름");
  });

  await rule("4) 보관함 파일 · 미디어 줄 이름도 지운다", async () => {
    const { fileItems, siteMedia } = await import("../lib/files/items");
    const plans = [{ id: "a", title: `가게${"‮"}fdp.exe`, updatedAt: "2026-12-04T00:00:00Z", sections: { s: { markdown: "본문" } } }];
    for (const item of fileItems(plans, { a: "draft" })) assert.ok(!hasControl(item.title), `파일 줄 — ${JSON.stringify(item.title)}`);
    const media = siteMedia("a", plans[0].title, { status: "draft", versions: [{ config: { heroImageUrl: "https://example.com/a.jpg" } }] }, () => false);
    assert.ok(media.length === 1 && !hasControl(media[0].title), "미디어 줄");
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n이름 속 방향 글자 규칙 통과");
});
