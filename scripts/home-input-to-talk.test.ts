import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LANDING_IDEA_KEY, LANDING_IDEA_TTL_MS } from "../lib/plan-builder/landing-idea";
import { TALK_HOME } from "../lib/talk/entry";
import { HOME_ENTRY_SAY, homeStartHref, takeHomeStart } from "../lib/talk/home-start";

/*
 * 규칙: 첫 화면(/)에서 쓴 말 · 누른 시작 단추는 대화 탭(/plan/talk)의 첫 마디가 된다(2026-12-08 사이트 점검 — 큰 입력칸에 쓴 말이 옛 작업실로 갔다).
 *   1) 보내는 길은 대화 탭 주소 하나, 주소에 글을 싣지 않는다(남이 만든 링크로 손님 말을 지어 보내지 못하게)
 *   2) 대화 화면은 열릴 때 맡긴 말을 한 번 꺼내 지운다 — 두 번 열어도 한 번만. 5분 지난 것 · 뜻 없는 글은 버린다
 *   3) 화면 배선: 첫 화면 입력칸 · 시작 단추 · '내 사업으로 해 보기' 카드는 homeStartHref 를 쓰고, 대화 화면은 takeHomeStart 로 꺼내 보낸다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function storage() {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}
const NOW = 1_800_000_000_000;

// 1) 보내는 길
{
  const store = storage();
  const href = homeStartHref(store, "  회사 근처에서 무인 김밥 가게를 해보고 싶어요.  ", NOW);
  assert.equal(href, TALK_HOME, "첫 화면 입력 → 대화 탭");
  assert.ok(!href.includes("idea") && !href.includes("김밥"), "주소에 글이 실리지 않는다");
  assert.ok(store.values.has(LANDING_IDEA_KEY), "쓴 말은 이 탭 세션 저장소에 맡긴다");
  // 빈 글 · 뜻 없는 글은 맡기지 않고 대화 탭만 연다
  for (const empty of ["", "   ", "ㅇㄷㅈㅇㅂㅈㅇ", "asdf"]) {
    const blank = storage();
    assert.equal(homeStartHref(blank, empty, NOW), TALK_HOME);
    assert.equal(blank.values.size, 0, `맡기지 않는다: "${empty}"`);
  }
  // 저장소가 막혀도 대화 탭은 연다
  assert.equal(homeStartHref(null, "동네 카페", NOW), TALK_HOME);
}

// 2) 받는 쪽 — 한 번만 · 5분 · 주소 안 봄
{
  const store = storage();
  homeStartHref(store, "수제 캔들을 스마트스토어에서 팔고 싶어요.", NOW);
  assert.equal(takeHomeStart(store, NOW + 1000), "수제 캔들을 스마트스토어에서 팔고 싶어요.", "대화 화면이 첫 마디로 꺼낸다");
  assert.equal(takeHomeStart(store, NOW + 2000), null, "두 번째로 열면 없다(새로 고침 · 뒤로 가기로 두 번 보내지 않게)");
  homeStartHref(store, "아파트 상가에 초등 공부방", NOW);
  assert.equal(takeHomeStart(store, NOW + LANDING_IDEA_TTL_MS + 1), null, "5분 지난 글은 버린다");
  assert.equal(store.values.size, 0, "버린 글도 지운다");
  assert.equal(takeHomeStart(null, NOW), null);
  // 시작 단추 문장도 같은 길로 그대로 꺼내진다
  for (const say of Object.values(HOME_ENTRY_SAY)) {
    const s = storage();
    homeStartHref(s, say, NOW);
    assert.equal(takeHomeStart(s, NOW), say);
    assert.ok(say.length <= 60, "시작 단추 문장은 짧게");
  }
  assert.equal(takeHomeStart.length, 2, "주소(검색 문자열)를 받지 않는다");
}

// 3) 화면 배선
{
  const hero = read("components/home-prompt-hero.tsx");
  assert.match(hero, /router\.push\(homeStartHref\(/, "입력칸 보내기 → homeStartHref");
  assert.match(hero, /HOME_ENTRY_SAY\.exploring/, "'아직 없어요' 단추 → 추천 부탁 첫 마디");
  assert.doesNotMatch(hero, /newChatHref|newChatEntryHref|landingIdeaHref/, "옛 새 대화 주소 함수를 쓰지 않는다");
  const sections = read("components/home-prompt-sections.tsx");
  assert.match(sections, /homeStartHref\(tabStorage\(\), HOME_ENTRY_SAY\[card\.entry\]/, "'내 사업으로 해 보기' 카드 → 첫 마디");
  assert.doesNotMatch(sections, /newChatHref|newChatEntryHref/, "옛 새 대화 주소 함수를 쓰지 않는다");
  const talk = read("app/plan/talk/Talk.tsx");
  assert.match(talk, /takeHomeStart\(tabStorage\(\), Date\.now\(\)\)/, "대화 화면이 열릴 때 꺼낸다");
  assert.match(talk, /if \(homeSay && !startOnce\.current\) startOnce\.current = \{ text: homeSay \}/, "꺼낸 말은 바로 보낼 말(둘러보기 [시작]과 같은 길)");
}

console.log("home input to talk: passed");
