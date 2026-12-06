import type { ScreenElement } from "./types";

/*
 * 승인한 값 그대로만 — 승인 카드를 열 때 화면의 입력값을 도장(stamp)으로 찍어 두고, 승인 뒤 단추를 누르기 직전에 다시 찍어 견준다.
 *   같으면 승인한 그 단추 하나만 누른다(runner.ts pressApproved). 다르면 누르지 않고 바뀐 값으로 승인 카드를 다시 연다(사장님 결정 D4 —
 *   '승인 카드에서 승인한 값과 화면 값이 그대로일 때' 엔진이 누른다).
 * 도장은 값 자체를 담지 않는다(짧은 해시) — 작업 기록 · 상태로 나가지 않고, 손님 값이 메모리에 두 번 남지 않는다.
 * 보는 칸: 글 칸 · 긴 글 칸 · 고르는 칸의 값, 체크 칸 · 동그라미의 켜짐. 단추 · 숨은 칸 · 파일 칸은 보지 않는다(값이 아니다).
 * 민감한 칸(비밀번호 · 카드 …)은 드라이버가 값을 읽지 않으므로(types.ts ScreenElement.value) 빈 글로 들어간다 — 그 칸이 바뀐 것은 이 도장으로 알 수 없다.
 * 칸의 자리(rect)는 보지 않는다 — 화면이 조금 밀려도 같은 칸 · 같은 값이면 같은 도장이다.
 */
const SKIP = new Set(["submit", "button", "image", "reset", "hidden", "file"]);

/** 도장에 들어가는 칸인가 */
export function valueField(el: ScreenElement): boolean {
  if (el.submit || !["input", "textarea", "select"].includes(el.kind)) return false;
  return !(el.kind === "input" && SKIP.has((el.inputType ?? "text").toLowerCase()));
}

/** 칸 하나의 한 줄 — 종류 · 이름 · 값(앞뒤 빈칸 정리) · 켜짐 */
const line = (el: ScreenElement) => {
  const type = (el.inputType ?? "").toLowerCase(), toggle = el.kind === "input" && (type === "checkbox" || type === "radio");
  return [el.kind, type, (el.name ?? "").trim(), el.label.replace(/\s+/g, " ").trim(), toggle ? (el.checked ? "on" : "off") : (el.value ?? "").replace(/\s+/g, " ").trim()].join("\u0001");
};

/** FNV-1a 32비트 두 벌(앞 · 뒤 씨앗) — 겹칠 일이 거의 없는 짧은 도장 */
function hash(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193 + 2) >>> 0;
  }
  return `${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}

/** 화면 입력값의 도장 — 화면 순서대로의 칸 줄을 해시한다 */
export function valuesStamp(elements: readonly ScreenElement[] | undefined): string {
  return hash((elements ?? []).filter(valueField).map(line).join("\u0002"));
}

/** 승인한 뒤 값이 바뀌었는가 — 승인 때 도장이 없으면(예전 기록) 바뀌지 않은 것으로 본다 */
export const valuesChanged = (approved: string | undefined, now: readonly ScreenElement[] | undefined): boolean => approved !== undefined && approved !== valuesStamp(now);

/** 값이 바뀌어 다시 여쭐 때 카드의 한 줄 */
export const VALUES_CHANGED_MESSAGE = "승인하신 뒤 화면의 값이 바뀌었어요. 바뀐 값으로 다시 확인해 주세요.";
/** 작업 기록 한 줄 */
export const VALUES_CHANGED_STEP = "승인하신 뒤 값이 바뀌어서 누르지 않고 다시 여쭤봐요";
