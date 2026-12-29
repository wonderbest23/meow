/*
 * 화면 점검의 '오늘' — 미리보기 서버와 찍는 브라우저의 시계를 eye.json 의 day 오전 10:17 부터 흐르게 맞춘다.
 * 까닭(2026-12-29 독립 대조): 날짜를 가리고 견주었더니 글 속의 날짜 · 기한이 바뀌어도 몰랐고, 가리지 못한 '남은 기간 11일' · 오늘 공고는 하루만 지나도 화면이 달라졌다고 나왔다.
 * 시계가 늘 같은 날이면 날짜를 가릴 까닭이 없다. 다른 날의 모습을 보려면(판매 시작 뒤 …) day 를 옮기고 다시 찍는다 — 정말 달라지는 화면만 점검자가 본다.
 *   서버   미리보기에 늘 붙는 fake-anthropic.mjs 가 EYE_CLOCK 이 있을 때만 부른다 — 화면 점검 말고는 아무 데도 안 쓴다
 *   브라우저 capture.mjs 가 화면을 열기 전에 setClock 을 넣는다
 */
import { readFileSync, writeFileSync } from "node:fs";

export const CLOCK = ".next/eye-clock.json";
/** 이 실행의 Date 를 shift(ms)만큼 옮긴다 — 서버와 브라우저가 같은 함수를 쓴다(바깥 것을 쓰지 않는다) */
export function setClock(shift) {
  const Real = globalThis.Date, now = () => Real.now() + shift;
  const Moved = new Proxy(Real, {
    construct: (target, args, as) => Reflect.construct(target, args.length ? args : [now()], as),
    apply: () => new Real(now()).toString(),
    get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
  });
  Object.defineProperty(Real.prototype, "constructor", { value: Moved, writable: true, configurable: true });
  globalThis.Date = Moved;
}

if (process.argv.includes("--start")) {
  const { day } = JSON.parse(readFileSync("lib/look/eye.json", "utf8")), from = Date.parse(`${day}T10:17:00+09:00`), shift = from - Date.now();
  writeFileSync(CLOCK, JSON.stringify({ day, from, shift }));
  process.stdout.write(String(shift));
} else if (process.env.EYE_CLOCK) setClock(Number(process.env.EYE_CLOCK));
