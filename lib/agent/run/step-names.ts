import { detectPii } from "../../talk/pii";
import type { ScreenElement } from "./types";

/*
 * 걸음 이름 — 손님이 보는 작업 기록 한 줄. 누른 걸음은 드라이버가 읽은 화면 요소의 이름으로 '무엇을 눌렀는지'를 말한다.
 *   단추 → "'장바구니' 단추를 눌렀어요" · 링크 → "'어린 왕자' 링크를 눌렀어요" · 그 밖 → "'X'을(를) 눌렀어요" · 이름이 없을 때만 "화면을 눌렀어요"
 * 가림: 이름에 손님 값(이 일에서 넣은 글 · 내 사업 정보 값)이 들었거나 개인 식별 번호 모양 · 메일 · 긴 숫자가 있으면 이름을 쓰지 않는다(이름 없는 문구로).
 * 같은 문구가 잇따르면 한 줄(runner.record). 규칙 시험: scripts/run-finish-words.test.ts
 * 운영 2026-12-07: 아홉 번 호출 실행의 기록이 '사이트에 접속했어요 / 화면을 내렸어요 / 화면을 눌렀어요' 세 줄뿐이었다
 */
export const NO_NAME_CLICK = "화면을 눌렀어요";
const MAX = 24;

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const short = (text: string) => { const one = flat(text); return one.length > MAX ? `${one.slice(0, MAX)}…` : one; };
const squash = (text: string) => flat(text).toLowerCase().replace(/\s+/g, "");

/** 걸음 이름에 써도 되는 이름인가 — 아니면 null */
export function safeName(label: string | null | undefined, hidden: readonly string[]): string | null {
  const name = flat(label ?? "");
  if (!name || !/[\p{L}\p{N}]/u.test(name)) return null;
  if (detectPii(name) || /@|\d{6,}|\d{2,4}[-\s]\d{3,4}[-\s]\d{4}/.test(name)) return null;
  const plain = squash(name);
  for (const word of hidden) { const key = squash(word); if (key.length >= 2 && (plain.includes(key) || (plain.length >= 2 && key.includes(plain) && plain.length >= key.length * 0.6))) return null; }
  return short(name);
}

/** 누른 걸음 */
export function clickStep(el: ScreenElement | null | undefined, hidden: readonly string[]): string {
  const name = el ? safeName(el.label, hidden) : null;
  if (!name || !el) return NO_NAME_CLICK;
  return el.kind === "button" ? `'${name}' 단추를 눌렀어요` : el.kind === "link" ? `'${name}' 링크를 눌렀어요` : `'${name}'을(를) 눌렀어요`;
}

/** 칸 채운 걸음 — 넣은 값은 쓰지 않는다(칸 이름만) */
export function typeStep(el: ScreenElement | null | undefined, hidden: readonly string[]): string {
  const name = el ? safeName(el.label, hidden) : null;
  return name ? `'${name}' 칸을 채웠어요` : "칸을 채웠어요";
}

/** 고른 걸음 — 고른 보기가 손님 값이면 이름을 쓰지 않는다 */
export function selectStep(option: string, hidden: readonly string[]): string {
  const name = safeName(option, hidden);
  return name ? `'${name}'을(를) 골랐어요` : "보기를 골랐어요";
}

/** 화면 옮기기 — 아래 · 위 */
export const scrollStep = (dy: number): string => (dy < 0 ? "화면을 올렸어요" : "화면을 내렸어요");
