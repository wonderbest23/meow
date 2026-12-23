/*
 * 화면 그림 한 장을 대화 기록에 남길 그림(data 주소)으로 옮긴다.
 * 넘겨받기 화면 그림은 blob 주소이고 그림 두 장 뒤 · 통로가 닫히면 지워진다(lib/agent/remote/live.ts FRAME_WIRE.keepUrls) — 그 주소를 그대로 남기면 답한 승인 카드 · 만료된 브라우저 카드의 썸네일이 빈 그림이 된다.
 * 가져오기(fetch)는 부르는 그 순간에 시작한다(await 앞) — 주소가 곧바로 지워져도 이미 읽기 시작한 그림은 받는다. 실패하면 "" (썸네일 없이 남는다).
 * 그림은 이 기기 메모리에만 둔다(저장하지 않는다 — app/plan/talk/TalkCards.tsx). 규칙 시험: scripts/talk-cards.test.ts
 */
import { canvasBlankUrl } from "../device/bridge";

export function stillFrame(src: string, get: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<string> {
  if (!src || src.startsWith("data:")) return Promise.resolve(src);
  let reading: Promise<Response>;
  try { reading = get(src); } catch { return Promise.resolve(""); }
  return reading.then(async (res) => {
    if (!res.ok) return "";
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return `data:${blob.type || "image/jpeg"};base64,${btoa(text)}`;
  }).catch(() => "");
}

declare const shown: unique symbol;
/**
 * 기록에 남겨도 되는 그림(data 주소) — 남길 그림 고르기를 거친 것(빈 그림으로 판정되지 않은 그림 · 판정하지 못한 그림도 들어 있다). shownStill 만 만든다.
 * 대화에 남는 카드의 썸네일(app/plan/talk/TalkCards.tsx rememberApprovalThumb) · 모음함 캡처(lib/artifacts/capture-client.ts keepCapture)는 이 꼴만 받는다 — 판정 없이 남기려 하면 타입 검사가 막는다.
 */
export type ShownStill = string & { readonly [shown]: true };
/** data 주소 그림이 빈 그림(사실상 한 색)인가 — 판정하지 못하면 던진다 */
export type StillBlank = (src: string) => Promise<boolean>;
/** 판정을 기다리는 한도(ms) — 넘으면 판정하지 못한 것으로 보고 그림 그대로. 카드를 기록으로 넘기는 일이 판정 때문에 멈추지 않는다 */
export const STILL_JUDGE_MS = 1500;
/*
 * 기록에 남길 그림 고르기 — 후보(그 순간 그림 · 떠 둔 사본)를 차례로 보고 빈 그림(사실상 한 색)이 아닌 첫 그림. 다 비었으면 ""(그림 없이 남는다).
 * 2026-12-23 운영: 모음함 › 미디어에 온통 흰 캡처가 있었다 — 카드가 기록으로 넘어가는 순간 서버 브라우저가 빈 화면이면 그 흰 그림이 남은 카드의 썸네일이 되고 모음함으로 갔다.
 * 판정은 기기 다리와 같은 것 하나(lib/agent/device/bridge.ts canvasBlankUrl → blankPixels). 판정하지 못한 그림(못 풂 · 캔버스 없음 · 한도 STILL_JUDGE_MS 를 넘김)은 그대로 남긴다 — 찍힌 화면을 잃지 않게.
 * 그림 data 주소가 아닌 것은 남기지 않는다. 같은 그림은 한 번만 풀어 본다. 규칙 시험: scripts/rule-kept-picture-not-blank.test.ts
 */
export async function shownStill(candidates: readonly string[], blank: StillBlank | null = typeof document === "undefined" ? null : canvasBlankUrl, waitMs: number = STILL_JUDGE_MS): Promise<ShownStill | ""> {
  const empty = new Set<string>();
  for (const src of candidates) {
    if (!src.startsWith("data:image/") || empty.has(src)) continue;
    if (!blank || !(await judgedBlank(blank, src, waitMs))) return src as ShownStill;
    empty.add(src);
  }
  return "";
}
/** 판정 한 번 — 던짐 · 못 풂 · 한도를 넘김은 모두 '빈 그림이 아님'(그림 그대로) */
function judgedBlank(blank: StillBlank, src: string, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), waitMs);
    const done = (isBlank: boolean) => { clearTimeout(timer); resolve(isBlank); };
    Promise.resolve().then(() => blank(src)).then((isBlank) => done(isBlank === true), () => done(false));
  });
}
