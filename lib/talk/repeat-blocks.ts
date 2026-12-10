import raw from "../../data/talk/repeat-blocks.json";

/*
 * 한 차례 답은 같은 글을 두 번 보이지 않는다 — 한 곳(값은 data/talk/repeat-blocks.json).
 * 2026-12-11 손님 대화 점검 18차 2: 답(되짚기 + 번호 질문 둘)이 한 말 안에 똑같이 두 번(말풍선 둘). AI 가 답을 쓰고 도구를 부른 뒤
 *   (우리 도구 → 다음 걸음 · 웹 검색 → 같은 걸음 · 서버 도구 이어 가기 → 다음 걸음) 같은 답을 다시 썼고, 엔진(lib/talk/engine.ts)은 걸음 글을 빈 줄로 이어 붙여 그대로 확정 답으로 냈다.
 *   그 글은 질문 줄이 넷이라 가벼운 질문 답의 고정 말(lib/talk/light-questions.ts)도 건너뛰었다.
 * 덩어리(문단 · 말풍선)의 글자(공백을 뺀 것)가 앞에 남긴 덩어리들의 글자에 이미 다 들어 있으면 뺀다 — 공백 · 줄 · 문단 나눔만 다른 다시 씀도 같은 글이다.
 *   짧은 덩어리(minChars 미만)는 혼자서는 빼지 않고, 빠진 덩어리 바로 옆일 때만 함께 뺀다.
 * 쓰는 곳: 손님 글이 되는 곳(lib/talk/customer-words.ts customerText — 엔진 확정 답 · 기록, 가벼운 질문 모양보다 먼저)과
 *   화면 말풍선(lib/talk/stream-events.ts talkBubbles — 흐르는 동안 · 예전 기록 · 끝난 답 다시 받기). 규칙 시험: scripts/rule-no-repeat-in-turn.test.ts
 */
const MIN_CHARS: number = (raw as { minChars: number }).minChars;
const bare = (text: string) => text.replace(/\s+/g, "");

/** 앞 덩어리들에 글자가 이미 다 든 덩어리를 뺀 목록 — 바뀐 것이 없으면 같은 목록(같은 배열) */
export function uniqueBlocks(blocks: readonly string[]): string[] {
  const keys = blocks.map(bare);
  const drop = blocks.map(() => false);
  // 긴 덩어리 — 앞에 남긴 글자에 다 들었으면 뺀다
  let seen = "";
  keys.forEach((key, index) => {
    if (key.length >= MIN_CHARS && seen.includes(key)) drop[index] = true;
    else seen += key;
  });
  // 짧은 덩어리 — 빠진 덩어리 바로 옆이고 앞 글에 들었으면 함께 뺀다
  let before = "";
  keys.forEach((key, index) => {
    if (key && key.length < MIN_CHARS && (drop[index - 1] || drop[index + 1]) && before.includes(key)) drop[index] = true;
    if (!drop[index]) before += key;
  });
  return drop.some(Boolean) ? blocks.filter((_block, index) => !drop[index]) : [...blocks];
}

/** 글 안의 같은 문단(빈 줄로 나뉜 덩어리)을 한 번만 — 바뀐 것이 없으면 같은 글 */
export function dropRepeatedBlocks(text: string): string {
  const blocks = text.split(/\n[ \t]*\n+/);
  if (blocks.length < 2) return text;
  const kept = uniqueBlocks(blocks);
  return kept.length === blocks.length ? text : kept.join("\n\n");
}
