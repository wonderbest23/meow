/**
 * 뜻 없는 글('ㅇㄷㅈㅇㅂㅈㅇ', 'ㅋㅋㅋ', 'asdf', 'ㅁㄴㅇㄹ', '....')인지 — 첫 말로 보내도 사업을 만들지 않고 AI도 부르지 않는다(2026-11-30 사장님:
 * "의미 없는 문구에도 답장하는 게 이상해. 단어도 오타도 아니고 장난이잖아"). 예전엔 이런 글도 AI가 실마리를 찾아 사업 한 줄로 바꿔 넣었다(2026-11-19).
 * 낱말이 하나라도 있으면('카페', '쿠키 공방', 'pt', '아무거나') 뜻 없는 글이 아니다 — 그 글은 예전처럼 읽는다. 규칙만 쓴다(AI 없음).
 */
const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890"];

export function meaninglessText(text: string): boolean {
  const value = text.normalize("NFC").replace(/[\u200B-\u200D\uFEFF]/g, "");
  const core = value.replace(/[\s.,!?~…^;:'"`()[\]{}<>@#$%&*+=_|\\/ㆍ·ㅡ-]/g, "");
  if (!core) return true;
  // 한글 낱자 · 숫자만(ㄱ-ㅎ, ㅏ-ㅣ, 0-9) — 'ㅇㄷㅈㅇㅂㅈㅇ', 'ㅋㅋ', 'ㅁㄴㅇㄹ', '1234'(숫자만으로는 사업 설명이 아니다)
  if (/^[\u3131-\u318E\d]+$/.test(core)) return true;
  // 같은 글자 하나를 되풀이('가가가가', 'aaaa', 'ㅎㅎㅎ')
  const chars = [...core.toLowerCase()];
  if (chars.length >= 3 && new Set(chars).size === 1) return true;
  // 영문만: 자판을 차례로 누른 글('asdf', 'qwer', 'zxcv', 'sdfgh') 또는 모음이 하나도 없는 5자 이상('sdfkj') — 'bbq' · 'kfc' · 'sns' 같은 줄임말은 막지 않는다
  if (/^[a-z]+$/i.test(core) && core.length >= 4) {
    const lower = core.toLowerCase();
    if (lower.length >= 5 && !/[aeiouy]/.test(lower)) return true;
    if (lower.length >= 4 && KEYBOARD_ROWS.some(row => row.includes(lower) || row.split("").reverse().join("").includes(lower))) return true;
  }
  return false;
}

/** 뜻 없는 첫 말 대신 보여 주는 한 줄 — 답장(말풍선) 없이 입력칸 위에만 */
export const NOT_A_BUSINESS_HINT = "어떤 사업인지 한 문장으로 적어 주세요. 예: 동네에서 수제 도시락을 팔고 싶어요";
