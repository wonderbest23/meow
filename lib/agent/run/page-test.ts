import { secretLooking } from "./requests";

/*
 * 화면 조건 견주기 한 곳 — 기다림의 공개 화면 확인(lib/wait/probes.ts · 오늘창업 서버)과 로그인 화면 지켜보기(scripts/agent-runner/remote/watch.ts · 작업 서버)가
 * 같은 함수를 쓴다. 작업 서버 이미지(lib/agent 아래만 들어간다)에도 들어가야 해서 여기에 둔다. AI 를 부르지 않는다 · 화면 글은 견주는 데만 쓰고 남기지 않는다.
 *   조건 네 가지   나타남 · 사라짐(글이 화면에 있나) · 아래로 · 위로(그 글 근처의 첫 숫자 — 없으면 화면의 첫 값 원 · ₩). 숫자를 못 찾으면 '읽을 수 없음'
 *   조건 글        1~40자 · 비밀처럼 생긴 글(비밀번호 · 카드 · 주민번호 모양)은 받지 않는다(./requests.ts secretLooking)
 *   로그인 화면    주소 모양(LOGIN_PATH) — 공개 화면이 아니라 계정이 필요한 화면으로 넘어갔다
 */
export type PageTest = { type: "appears" | "disappears"; text: string } | { type: "below" | "above"; value: number; near?: string };

/** 로그인 화면 주소 모양 */
export const LOGIN_PATH = /\/(log-?in|sign-?in|signin|auth\/|member\/login|users?\/sign_in|account\/login)/i;

const NEAR_CHARS = 40;
export const squash = (text: string) => text.replace(/\s+/g, " ").trim();
const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/;
const PRICE = /(?:₩\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*원|₩\s*(\d{1,3}(?:,\d{3})+|\d+)/;
const toNumber = (text: string) => Number(text.replace(/,/g, ""));

/** 견줄 숫자 — near 가 있으면 그 글 바로 뒤(가까운 곳)의 첫 숫자, 없으면 화면의 첫 값(원 · ₩) */
function pickNumber(text: string, near?: string): number | null {
  if (near) {
    const word = squash(near);
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
      const found = NUMBER.exec(text.slice(at + word.length, at + word.length + NEAR_CHARS));
      if (found) return toNumber(found[0]);
    }
    return null;
  }
  const found = PRICE.exec(text);
  return found ? toNumber(found[1] ?? found[2]) : null;
}

/** 화면 글과 조건 — 맞음 · 아직 · 읽을 수 없음(견줄 숫자 · 글이 없음) */
export function judgePage(rawText: string, test: PageTest): "met" | "not_yet" | "unreadable" {
  const text = squash(rawText);
  if (!text) return "unreadable";
  if ("text" in test) return text.includes(squash(test.text)) === (test.type === "appears") ? "met" : "not_yet";
  const value = pickNumber(text, test.near);
  if (value === null || !Number.isFinite(value)) return "unreadable";
  return (test.type === "below" ? value <= test.value : value >= test.value) ? "met" : "not_yet";
}

const words = (raw: unknown, max: number): string | null => {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return [...text].length >= 1 && [...text].length <= max && !secretLooking(text) ? text : null;
};

/** 화면 조건 네 가지 — 작업 서버의 지켜보기(scripts/agent-runner/remote/watch.ts)도 같은 검사를 쓴다 */
export function cleanPageTest(raw: unknown): PageTest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  if (input.type === "appears" || input.type === "disappears") {
    const text = words(input.text, 40);
    return text ? { type: input.type, text } : null;
  }
  if (input.type === "below" || input.type === "above") {
    const value = typeof input.value === "number" ? input.value : typeof input.value === "string" ? Number(input.value.replace(/[,\s원₩]/g, "")) : NaN;
    if (!Number.isFinite(value) || value <= 0 || value > 1e12) return null;
    if (input.near === undefined || input.near === null || input.near === "") return { type: input.type, value };
    const near = words(input.near, 40);
    return near ? { type: input.type, value, near } : null;
  }
  return null;
}
