import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { MY_MENU_GROUPS, MY_SUB_SCREENS, SAFETY_NOTE_HREF } from "../lib/prefs/settings-menu";

/*
 * 로그인 카드의 안심 안내 줄 — 규칙 시험(카드 안 '로그인 정보는 암호화…' 꼴 줄). 화면 소스만 읽는다 · AI 0번.
 *   실측: 로그인 카드의 안내 줄은 누르는 줄, 연결 카드의 안내 문장은 누르지 않는 글(카드 안 누를 곳은 [연결하기] 하나 — registry act/3/connectCard.buttons)
 *   (가) 안내 줄은 모두 한 곳(SAFETY_NOTE_HREF = 내 설정 › '맡긴 정보는 이렇게 다뤄요' 안내 카드가 여는 하위 화면)으로 간다 — 그 화면이 저장소에 있다
 *   (나) 안내 줄 글(카드마다 그 글 상수)은 모두 그 링크 안에 있다 — 글만 있고 누를 수 없는 안내 줄이 없다
 *   (다) 앱 안에서 연다 — 안내 줄 링크에 새 창(target) 없음 · next/link(같은 앱 안 이동)
 *   (라) 대화 카드 부품 어디서도 우리 주소(/ 로 시작 · *_HREF 상수)를 새 창으로 열지 않는다 — 앱(Capacitor)에서 새 창은 바깥 브라우저로 튄다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n").join("\n     ")}`); }
}
/** 안내 줄이 있는 카드 부품 · 그 줄의 글 상수 · 표시(data-*) */
const CARDS = [
  { file: "components/agent-vault-login-card.tsx", text: "{VAULT_CARD_TEXT.notice}", mark: "data-vault-login-notice" },
  { file: "components/talk-rest-cards.tsx", text: "{REST_LOGIN_HINT.safe}", mark: "data-rest-safe" },
] as const;
/** 여는 태그 하나씩 — 표시가 든 태그 */
const tagsWith = (code: string, mark: string) => [...code.matchAll(/<([A-Za-z]+)\b[^<>]*?(?:\{[^{}]*\}[^<>]*?)*>/g)].map((m) => m[0]).filter((tag) => tag.includes(`${mark}=`));

rule("(가) 안내 줄은 모두 한 곳 — '맡긴 정보는 이렇게 다뤄요' 안내 카드가 여는 하위 화면(저장소에 있다)", () => {
  assert.equal(SAFETY_NOTE_HREF, MY_SUB_SCREENS.privacy.href);
  const note = MY_MENU_GROUPS.find((group) => group.id === "privacy")?.note;
  assert.equal(note?.href, SAFETY_NOTE_HREF, "내 설정의 안내 카드와 같은 화면");
  assert.ok(existsSync(new URL(`../app${SAFETY_NOTE_HREF}/page.tsx`, import.meta.url)), "그 화면이 있다");
  for (const card of CARDS) {
    const tags = tagsWith(read(card.file), card.mark);
    assert.ok(tags.length >= 1, `${card.file} 에 ${card.mark} 줄이 있다`);
    for (const tag of tags) assert.match(tag, /href=\{SAFETY_NOTE_HREF\}/, `${card.file} ${card.mark} → SAFETY_NOTE_HREF`);
  }
  assert.ok(!/noticeHref/.test(read("lib/agent/vault-login/card.ts")), "카드 글 표에 따로 적은 주소가 없다(한 곳)");
});

rule("(나) 안내 줄 글은 모두 그 링크 안 — 누를 수 없는 안내 줄이 없다", () => {
  for (const card of CARDS) {
    const code = read(card.file);
    const at = [...code.matchAll(new RegExp(card.text.replace(/[{}.]/g, (c) => `\\${c}`), "g"))].map((m) => m.index!);
    assert.ok(at.length >= 1, `${card.file} 에 ${card.text}`);
    for (const index of at) {
      const open = code.lastIndexOf("<Link", index), close = code.lastIndexOf("</Link>", index);
      assert.ok(open > close, `${card.file} 의 ${card.text} 는 <Link> 안에 있다`);
      assert.match(code.slice(open, index), /href=\{SAFETY_NOTE_HREF\}/, `${card.file} 의 ${card.text} 링크는 SAFETY_NOTE_HREF`);
    }
  }
});

rule("(다) 앱 안에서 연다 — 안내 줄 링크에 새 창 없음 · next/link", () => {
  assert.match(SAFETY_NOTE_HREF, /^\/(?!\/)[a-z/-]+$/, "앱 안 주소(/ 로 시작하는 우리 화면 — 바깥 주소 · // 아님)");
  for (const card of CARDS) {
    const code = read(card.file);
    assert.match(code, /import Link from "next\/link";/, `${card.file} 는 next/link`);
    for (const tag of tagsWith(code, card.mark)) {
      assert.ok(tag.startsWith("<Link"), `${card.file} ${card.mark} 는 <Link>`);
      assert.ok(!/\btarget=/.test(tag) && !/\brel=/.test(tag), `${card.file} ${card.mark} 에 새 창 없음`);
    }
  }
});

rule("(마) 연결 카드의 안내 문장은 누르지 않는 글 — 실측대로 카드 안 누를 곳은 [연결하기] 하나", () => {
  const code = read("components/talk-rest-cards.tsx");
  const tags = tagsWith(code, "data-rest-connect-safe");
  assert.equal(tags.length, 1);
  assert.ok(tags[0].startsWith("<p"), "글(p) — 링크가 아니다");
});

rule("(라) 대화 카드 부품 어디서도 우리 주소를 새 창으로 열지 않는다", () => {
  const files = [
    ...readdirSync(new URL("../components", import.meta.url)).filter((name) => /^(talk-|agent-).*\.tsx$/.test(name)).map((name) => `components/${name}`),
    ...readdirSync(new URL("../app/plan/talk", import.meta.url)).filter((name) => name.endsWith(".tsx")).map((name) => `app/plan/talk/${name}`),
  ];
  assert.ok(files.length >= 10, "카드 부품을 읽었다");
  const bad: string[] = [];
  for (const file of files) {
    for (const [tag] of read(file).matchAll(/<[A-Za-z]+\b[^<>]*?(?:\{[^{}]*\}[^<>]*?)*>/g)) {
      if (!/\btarget=(?:"_blank"|\{)/.test(tag)) continue;
      if (/\bhref="\//.test(tag) || /\bhref=\{[^{}]*(?:HREF|Href|href\()[^{}]*\}/.test(tag) || /\bhref=\{`\//.test(tag)) bad.push(`${file}: ${tag.slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, [], "우리 주소를 새 창으로 여는 카드 링크");
});

if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
else console.log("\nall card-safety-link rules passed");
