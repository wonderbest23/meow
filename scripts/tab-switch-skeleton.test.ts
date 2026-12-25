import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { TALK_FRAME_PATHS } from "../lib/talk/entry";
import { TAB_FRESH_MS, tabNeedsFresh } from "../lib/talk/tab-fresh";

/*
 * 탭을 바꿔도 뼈대(제목 · 탭 줄)는 바로 보인다 — 원천 쪽 규칙(화면에서 재는 쪽: scripts/ui-rules.d/tab-switch-skeleton.mjs).
 * 2026-12-06 운영: 아래 탭을 누르면 본문이 1초쯤 하얗게 비었다. 까닭 셋 — 누를 때마다 서버에 다시 물음 · 들어가는 동안 모양에 제목이 없음 · 빈 모양이 한 번 뜨면 0.3초 붙잡힘.
 *   1) 탭 줄 링크는 화면 전체를 미리 받는다(prefetch 기본 true) — false 는 소개 화면 휴대폰 속 그림 하나뿐
 *   2) 다섯 칸 모두 들어가는 동안 모양(loading.tsx)이 있고, 옆 화면 넷은 가벼운 '<이름>Head.tsx'('use client' 없음)가 내보내는 '<이름>Loading' 하나를 그린다.
 *      그 Loading 과 진짜 화면은 같은 제목 부품('<이름>Head')을 쓴다 — 제목이 바로 보이고 진짜 화면이 떠도 움직이지 않는다. 제목 없는 빈 모양(TalkSideLoading)은 없다.
 *      가벼운 파일이어야 하는 까닭: 들어가는 동안 모양이 화면 코드 묶음이나 화면마다의 CSS 를 기다리면 그 모양마저 못 그려 위 단계의 빈 화면(탭 줄도 없음)이 떴다(미리보기에서 잼).
 *      그래서 제목 모양은 틀의 CSS(components/talk-side-screen.module.css — TalkSideTitle)에 둔다
 *   3) 미리 받은 화면은 최대 5분 묵을 수 있다 — 서버가 읽은 값(사용량 · 연결 목록 등)을 그리는 탭 화면은 보인 뒤 오래됐으면 조용히 새로 받는다(servedAt → FreshAfterShow).
 *      탭 화면의 서버 쪽이 문(talkPageGate) 말고 무엇을 더 기다리면(await) 이 표에 있어야 한다
 *   4) 새로 받을지 판단은 한 함수(lib/talk/tab-fresh.ts) — 10초가 지났거나, 기기 시계가 서버보다 늦어 나이를 모르면 새로 받는다
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** 옆 화면 넷 — 주소 → 그 화면 파일(page.tsx 가 그리는 화면) · 이름. 제목 · 들어가는 동안 모양은 '<이름>Head.tsx'(가벼운 파일) */
const SIDE: Record<string, { dir: string; name: string }> = {
  "/plan/explore": { dir: "app/plan/explore", name: "Explore" },
  "/plan/people": { dir: "app/plan/people", name: "People" },
  "/plan/files": { dir: "app/plan/files", name: "Files" },
  "/plan/my": { dir: "app/plan/my", name: "My" },
};
/** 서버가 읽은 값을 그리는 탭 화면 — 보인 뒤 오래됐으면 새로 받는다(규칙 3) */
const FRESH: Record<string, string> = {
  "/plan/my": "오늘 사용량 · 연결한 서비스 이름 · 화면 언어",
};
/** 문 말고 더 기다리지만 그리는 값이 켜짐 표시뿐인 탭 — 까닭 한 줄 */
const FRESH_NOT_NEEDED: Record<string, string> = {
  "/plan/talk": "서버 쪽 기다림은 금고 접근 갱신(그리는 값 아님)뿐 — 대화 기록은 화면이 열릴 때 직접 받는다",
  "/plan/explore": "서버 쪽 기다림은 사람들 칸 켜짐(스위치 · 미리보기 쿠키)뿐 — 손님 값이 아니다. 사람들 사업은 칸을 열 때 직접 받는다",
  "/plan/people": "서버 쪽 기다림은 일 지도 입구 켜짐(운영자 스위치 · 미리보기 쿠키)뿐 — 손님 값이 아니다. 사람 목록은 이 기기 저장에서 읽는다",
};

rule("1) 탭 줄 링크는 화면 전체를 미리 받는다 — false 는 소개 화면 그림 하나뿐", () => {
  const nav = code("app/plan/talk/TalkNav.tsx");
  assert.match(nav, /<Link key=\{tab\.id\} href=\{tab\.href\} prefetch=\{prefetch \?\? true\}/, "탭 줄 링크 prefetch 기본 true");
  const users = ["app/plan/talk/TalkFrame.tsx", "components/intro-site/phone-screen.tsx"];
  for (const file of users) assert.ok(code(file).includes("<TalkTabBar"), `${file} 가 탭 줄을 그린다`);
  assert.match(code("app/plan/talk/TalkFrame.tsx"), /<TalkTabBar current=\{current\} \/>/, "진짜 틀은 미리 받기 그대로(값을 넘기지 않음)");
  assert.match(code("components/intro-site/phone-screen.tsx"), /<TalkTabBar current="talk" prefetch=\{false\} \/>/, "소개 화면 그림만 미리 받지 않음");
});

rule("2) 다섯 칸 모두 들어가는 동안 모양 · 옆 화면 넷은 가벼운 '<이름>Head.tsx' 의 Loading(진짜 화면과 같은 제목 부품)", () => {
  assert.deepEqual(Object.keys(SIDE).sort(), TALK_FRAME_PATHS.filter((path) => path !== "/plan/talk").slice().sort(), "옆 화면 표 = 탭 줄 칸(대화 빼고)");
  for (const path of TALK_FRAME_PATHS) assert.ok(existsSync(new URL(`../app${path}/loading.tsx`, import.meta.url)), `${path}: loading.tsx`);
  assert.match(code("app/plan/talk/loading.tsx"), /<TalkFrame title="대화" state="loading" busy \/>/, "대화는 같은 틀(제목 글자가 없는 화면)");
  for (const [path, { dir, name }] of Object.entries(SIDE)) {
    const loading = code(`${dir}/loading.tsx`), page = code(`${dir}/page.tsx`), screen = code(`${dir}/${name}.tsx`), head = read(`${dir}/${name}Head.tsx`);
    assert.match(loading, new RegExp(`import \\{ ${name}Loading \\} from "\\./${name}Head";`), `${path}: loading 은 ${name}Head 의 ${name}Loading 을 가져온다`);
    assert.match(loading, new RegExp(`return <${name}Loading />;`), `${path}: loading 은 그것 하나만 그린다`);
    assert.ok(!/^\s*["']use client["']/.test(head), `${name}Head.tsx 는 'use client' 가 없는 가벼운 파일(화면 코드 묶음을 기다리지 않게)`);
    assert.ok(!/from "\.\/${name}"/.test(head), `${name}Head.tsx 는 화면 파일(${name}.tsx)을 가져오지 않는다`);
    assert.ok(!/\.module\.css"/.test(head), `${name}Head.tsx 는 화면마다의 CSS 를 가져오지 않는다(제목 모양은 틀의 CSS — TalkSideTitle)`);
    assert.match(head, /<TalkSideTitle /, `${name}Head 의 제목은 TalkSideTitle(틀의 CSS)`);
    assert.match(page, new RegExp(`import ${name} from "\\./${name}";`), `${path}: page 가 그리는 화면은 ${name}.tsx`);
    assert.match(screen, new RegExp(`import \\{[^}]*\\b${name}Head\\b[^}]*\\} from "\\./${name}Head";`), `${name}.tsx 가 같은 제목 부품을 가져온다`);
    assert.match(screen, new RegExp(`<${name}Head[ />]`), `${name}.tsx 가 제목 부품을 그린다`);
    const loadingBody = head.slice(head.indexOf(`export function ${name}Loading(`)).split("\n}")[0];
    assert.ok(loadingBody.length > 0 && head.includes(`export function ${name}Loading(`), `${name}Head.tsx 가 ${name}Loading 을 내보낸다`);
    assert.match(loadingBody, new RegExp(`<${name}Head[ />]`), `${name}Loading 안에 같은 제목 부품`);
    assert.match(loadingBody, /<TalkSideScreen [^>]*\bloading>/, `${name}Loading 은 들어가는 동안 상태(loading)로 그린다`);
  }
  assert.ok(!code("components/talk-side-screen.tsx").includes("TalkSideLoading"), "제목 없는 빈 모양(TalkSideLoading)은 없다");
  assert.match(code("components/talk-side-screen.tsx"), /state=\{loading \? "loading" : "thread"\}/, "옆 화면 틀이 들어가는 동안 상태를 받는다");
});

rule("3) 서버 값을 그리는 탭 화면은 보인 뒤 오래됐으면 조용히 새로 받는다 · 표 밖의 기다림 없음", () => {
  for (const path of TALK_FRAME_PATHS) {
    const page = code(`app${path}/page.tsx`);
    const waits = (page.match(/await [^;]+/g) ?? []).filter((line) => !/^await talkPageGate\(\)$/.test(line.trim()));
    if (!waits.length) { assert.ok(!(path in FRESH), `${path}: 기다림이 없는데 표에 있다`); continue; }
    assert.ok(path in FRESH || path in FRESH_NOT_NEEDED, `${path}: 문 말고 더 기다린다(${waits[0].slice(0, 60)}) — FRESH 표에 그리는 값을, 아니면 FRESH_NOT_NEEDED 에 까닭을`);
  }
  for (const path of Object.keys(FRESH)) {
    const page = code(`app${path}/page.tsx`), { dir, name } = SIDE[path];
    assert.match(page, /servedAt=\{Date\.now\(\)\}/, `${path}: page 가 그린 때(servedAt)를 넘긴다`);
    assert.match(code(`${dir}/${name}.tsx`), new RegExp(`<TalkSideScreen[^>]*servedAt=\\{servedAt\\}`), `${name}: 틀에 servedAt 을 넘긴다`);
  }
  const side = code("components/talk-side-screen.tsx");
  assert.match(side, /\{servedAt !== undefined && <FreshAfterShow servedAt=\{servedAt\} \/>\}/, "틀이 servedAt 이 있으면 FreshAfterShow 를 그린다");
  const fresh = code("components/fresh-after-show.tsx");
  assert.match(fresh, /if \(tabNeedsFresh\(servedAt, Date\.now\(\)\)\) router\.refresh\(\);/, "판단은 한 함수 · 새로 받기는 router.refresh(지금 화면을 둔 채)");
});

rule("4) 새로 받을지 판단 — 10초 안이면 그대로 · 지나면 새로 · 기기 시계가 늦어 나이를 모르면 새로", () => {
  const now = 1_800_000_000_000;
  assert.equal(TAB_FRESH_MS, 10_000);
  assert.equal(tabNeedsFresh(now, now), false, "방금 그린 화면");
  assert.equal(tabNeedsFresh(now - 9_000, now), false, "9초");
  assert.equal(tabNeedsFresh(now - 10_001, now), true, "10초 넘음");
  assert.equal(tabNeedsFresh(now - 5 * 60_000, now), true, "미리 받은 지 5분");
  assert.equal(tabNeedsFresh(now + 1_500, now), false, "서버 시계가 조금 빠름(2초 안)");
  assert.equal(tabNeedsFresh(now + 60_000, now), true, "기기 시계가 1분 늦음 — 나이를 모르니 새로");
  assert.equal(tabNeedsFresh(Number.NaN, now), true, "값이 이상하면 새로");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\ntab-switch-skeleton: 미리 받기 · 같은 제목 부품 · 오래된 값 새로 받기 · 판단 한 곳 — 통과");
