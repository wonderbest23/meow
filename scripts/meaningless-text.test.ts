import assert from "node:assert/strict";
import { meaninglessText } from "../lib/plan-builder/meaningless-text";
import { normalizeLandingIdea } from "../lib/plan-builder/landing-idea";

/*
 * 뜻 없는 첫 말은 사업을 만들지 않고 AI 도 부르지 않는다(2026-11-30 운영: 'ㅇㄷㅈㅇㅂㅈㅇ'에도 AI 가 '중고 판매 대행' 사업을 지어 답했다).
 * 낱말이 하나라도 있으면 막지 않는다 — 줄임말 · 짧은 업종 이름 · '아무거나'처럼 뜻이 있는 말은 예전처럼 읽는다.
 */
const junk = ["ㅇㄷㅈㅇㅂㅈㅇ", "ㅋㅋㅋ", "ㅋㅋ", "ㅁㄴㅇㄹ", "ㅎㅇ", "....", "asdf", "qwer", "zxcvb", "sdfkj", "가가가가", "aaaa", "ㅇㅇ ㅇㅇ", "  ", "ㅂㅂ!!", "1234567", "ㄴㄴ123"];
const words = ["카페", "쿠키 공방", "pt", "아무거나", "도시락", "cafe", "app", "shop", "네일", "ㅇㄷ카페", "치킨집 하고 싶어요", "1인 미용실", "돈 벌고 싶어", "테스트", "안녕", "ai 서비스", "bbq", "gym", "tea", "mbti 상담", "yoga", "CS 대행", "kfc", "sns 대행"];
for (const text of junk) assert.equal(meaninglessText(text), true, `뜻 없는 글: ${JSON.stringify(text)}`);
for (const text of words) assert.equal(meaninglessText(text), false, `낱말이 있는 글: ${JSON.stringify(text)}`);
// 홈 입력에서 넘기는 아이디어도 같은 규칙 — 뜻 없는 글은 넘기지 않는다
assert.equal(normalizeLandingIdea("ㅇㄷㅈㅇㅂㅈㅇ"), "");
assert.equal(normalizeLandingIdea("  동네 수제 도시락 가게 "), "동네 수제 도시락 가게");
console.log(`meaningless-text: ${junk.length + words.length + 2} checks passed`);
