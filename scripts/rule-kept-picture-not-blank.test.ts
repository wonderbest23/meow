import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { blankPixels } from "../lib/agent/device/bridge";
import { CAPTURES_PATH, keepCapture } from "../lib/artifacts/capture-client";
import { keptBrowserCard } from "../lib/talk/browser-card";

/*
 * 규칙: 한 색 그림(빈 화면)은 기록으로 남기지 않는다 — 대화에 남는 카드의 썸네일에도, 모음함(화면 캡처)에도.
 *   2026-12-23 운영 앱: 모음함 › 미디어에 2026-12-09 저장된 화면 캡처 한 장이 온통 흰 그림이었다(칸이 빈 구멍 · 열어도 흰 화면).
 *   까닭: 답한 승인 카드 · 끝난 브라우저 카드가 남기는 그림은 '그 순간 화면'인데, 그 순간 서버 브라우저가 빈 화면(뜨기 전 · 넘어가는 중)이면
 *         흰 그림이 그대로 남은 카드의 썸네일이 되고 모음함으로 갔다. 모음함 문(lib/artifacts/archive.ts)은 형식 · 크기만 본다.
 *   기기 길에 이미 있는 판정(lib/agent/device/bridge.ts blankPixels — 모든 점의 색 차이가 BLANK_SPREAD 이하)을 남기는 그림에도 건다. 판정은 한 곳.
 * 칸:
 *   1 고르기 — 후보(그 순간 그림 · 떠 둔 사본) 가운데 한 색이 아닌 첫 그림. 그 순간이 비었으면 사본, 둘 다 비었으면 그림 없이("")
 *   2 판정 실패(그림을 못 풂 · 캔버스 없음 · 판정이 한도 안에 안 끝남)는 그림 그대로(찍힌 화면을 잃지 않는다 — 기기 다리와 같은 기준. 카드를 기록으로 넘기는 일이 판정 때문에 멈추지 않는다) · 그림이 아닌 주소는 남기지 않는다
 *   3 판정은 한 곳 — 캔버스 판정이 blankPixels 를 쓰고, 기기 다리의 판정도 같은 함수로 간다. 화면을 그리지 않는 동안(가려진 탭 · 백그라운드)에도 끝나야 한다 — 그림 풀기(decode)를 기다리지 않고 실리기(load)를 기다린다
 *   4 남기는 두 길(답한 승인 카드 · 끝난 브라우저 카드)이 모두 고르기를 거친다 — 작업 카드가 고르지 않은 그림을 기록으로 넘기지 않는다
 *   5 기록의 두 문(남은 카드 썸네일 · 모음함 캡처)은 판정을 거친 꼴(ShownStill)만 받는다 — 그 꼴은 고르기 한 곳에서만 만든다(타입 검사가 지킨다)
 *   6 끝까지 — 흰 화면으로 끝난 일: 남는 카드에 그림 없음 · 모음함으로 아무것도 안 감 / 내용이 있는 화면: 남고 간다
 *     (떠 둔 사본은 1초에 한 번 뜨는 '가장 최근 화면'이다 — 흰 화면이 1초 넘게 이어진 뒤 끝나면 사본도 흰 화면이라 그림 없이 남는다. 앞서 본 화면을 되살리지는 않는다)
 *   7 캔버스 판정을 실제로 돌린다 — 노드에는 Image · 캔버스가 없어서 가짜 화면 도구(그림은 조금 뒤에 실린다 · 캔버스는 그려 넣은 점만 갖는다)를 끼우고,
 *     진짜 판정 함수(canvasBlankUrl · 기기 다리의 canvasBlank)와 제품이 부르는 그대로의 고르기(판정 · 한도를 건네지 않음)를 돌린다
 * 점 판정의 값(문턱)은 scripts/device-blank-shot.test.ts 가 본다.
 * 진짜 브라우저(그림 풀기 · 진짜 캔버스)에서의 끝까지는 자동 시험이 없다 — 2026-12-23 에 손으로 한 번 확인했다(크롬 · 아이폰 시뮬레이터 사파리에서 판정만,
 *   헤드리스 크롬의 실제 대화 화면에서 흰 화면 · 보통 화면). 미리보기 시험(scripts/talk-preview/flow-shots.ts)은 이 규칙을 보지 않는다.
 */
const failures: string[] = [];
/*
 * 끝까지 갔다는 표시 — 기다리던 약속이 영영 끝나지 않으면 노드는 할 일이 없어 종료 코드 0 으로 조용히 끝나고, 실행기(scripts/reliability-tests.mts)는 종료 코드만 봐서 통과로 적는다.
 * (2026-12-23 독립 대조: 판정 한도 타이머를 없애면 'ok 1' 한 줄만 찍고 통과로 끝났다 — 뒤 칸들도 돌지 않은 채.) 끝까지 못 갔으면 실패로 끝낸다.
 */
let finished = false;
process.on("exit", (exitCode) => { if (!finished && exitCode === 0) { console.log("FAIL 시험이 끝까지 가지 못했어요 — 기다리던 일이 끝나지 않았어요(남길 그림 고르기가 멈췄나요?)"); process.exitCode = 1; } });
/** 시험 쪽 한도 — 그 안에 끝나지 않으면 던진다. 제품의 한도가 사라져도 시험이 멈추지 않고 빨갛게 끝난다(이 타이머가 노드를 살려 둔다) */
function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} — ${ms}ms 안에 끝나지 않았어요`)), ms); })]).finally(() => clearTimeout(timer));
}
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
/** 주석을 뺀 코드 — 설명 글에 적힌 이름은 세지 않는다 */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" || entry.name.startsWith(".") ? [] : walk(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}
const APP_FILES = [...walk("app"), ...walk("components"), ...walk("lib")];
/** 설명 글(주석 줄)이 아닌 줄만 — 저장소 전체를 훑을 때는 줄 단위로 본다(길 목록의 "/api/dev/*" 같은 문자열이 주석 빼기 code() 를 흐트러뜨려 뒤쪽 코드를 가린다) */
const codeLines = (path: string) => read(path).split("\n").filter((line) => !/^\s*(?:\*|\/\*|\/\/|\{\/\*)/.test(line));
const filesWith = (needle: string) => APP_FILES.filter((path) => codeLines(path).some((line) => line.includes(needle)));

/** data 주소 꼴의 그림 — 이름이 곧 내용(가짜 판정이 이름을 본다) */
const pic = (name: string) => `data:image/jpeg;base64,${Buffer.from(name).toString("base64")}`;
const nameOf = (src: string) => Buffer.from(src.slice(src.indexOf(",") + 1), "base64").toString();
const WHITE = pic("white-screen"), WHITE_COPY = pic("white-copy"), FORM = pic("filled-form"), OLDER = pic("older-form");
/** 가짜 판정 — 한 색 그림의 이름은 white 로 시작한다. 본 차례를 적는다 */
const judge = () => { const seen: string[] = []; return { seen, blank: async (src: string) => { seen.push(src); return nameOf(src).startsWith("white"); } }; };

/*
 * 가짜 화면 도구 — 노드에는 Image · 캔버스가 없다. 진짜 판정 함수(canvasBlankUrl)가 밟는 걸음을 그대로 받아 주는 최소한만 만든다:
 *   그림은 주소를 준 뒤 조금 지나서 실린다(실리기 전 크기는 0 · 못 푸는 그림은 onerror) → 캔버스는 그려 넣은 점만 갖는다(안 그린 곳은 투명한 검정) → 읽으라는 영역의 점을 돌려준다.
 */
type Dots = { width: number; height: number; rgba: Uint8ClampedArray };
/** 한 색 바탕에 점 몇 개만 어둡게 찍은 그림 */
function dots(width: number, height: number, base: number, marks: [x: number, y: number][] = []): Dots {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < rgba.length; at += 4) rgba.set([base, base, base, 255], at);
  for (const [x, y] of marks) rgba.set([20, 20, 20, 255], (y * width + x) * 4);
  return { width, height, rgba };
}
function fakeScreen(pictures: Map<string, Dots | "broken">) {
  const state = { canvas: true };
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 0;
    naturalHeight = 0;
    dots: Dots | null = null;
    set src(url: string) {
      // 진짜 브라우저처럼 나중에 실린다(2026-12-23 실측 1~18ms)
      setTimeout(() => {
        const found = pictures.get(url);
        if (!found || found === "broken") { this.onerror?.(); return; }
        this.dots = found; this.naturalWidth = found.width; this.naturalHeight = found.height;
        this.onload?.();
      }, 5);
    }
  }
  class FakeCanvas {
    // 진짜 캔버스의 처음 크기 — 그림 크기로 맞추지 않으면 그림이 잘린다
    width = 300;
    height = 150;
    held: Uint8ClampedArray | null = null;
    dotsNow() {
      if (!this.held || this.held.length !== this.width * this.height * 4) this.held = new Uint8ClampedArray(this.width * this.height * 4);
      return this.held;
    }
    getContext(kind: string) {
      if (kind !== "2d" || !state.canvas) return null;
      return {
        drawImage: (image: FakeImage, left: number, top: number) => {
          if (!image.dots) return;
          const into = this.dotsNow(), from = image.dots;
          for (let y = 0; y < from.height; y++) for (let x = 0; x < from.width; x++) {
            const toX = x + left, toY = y + top;
            if (toX < 0 || toY < 0 || toX >= this.width || toY >= this.height) continue;
            into.set(from.rgba.subarray((y * from.width + x) * 4, (y * from.width + x) * 4 + 4), (toY * this.width + toX) * 4);
          }
        },
        getImageData: (left: number, top: number, width: number, height: number) => {
          const from = this.dotsNow(), data = new Uint8ClampedArray(width * height * 4);
          for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const fromX = x + left, fromY = y + top;
            if (fromX < 0 || fromY < 0 || fromX >= this.width || fromY >= this.height) continue;
            data.set(from.subarray((fromY * this.width + fromX) * 4, (fromY * this.width + fromX) * 4 + 4), (y * width + x) * 4);
          }
          return { data };
        },
      };
    }
  }
  const globals = globalThis as Record<string, unknown>;
  const before = { Image: globals.Image, document: globals.document };
  globals.Image = FakeImage;
  globals.document = { createElement: (tag: string) => { assert.equal(tag, "canvas", "판정은 캔버스만 만든다"); return new FakeCanvas(); } };
  return { state, remove() { for (const key of ["Image", "document"] as const) { if (before[key] === undefined) delete globals[key]; else globals[key] = before[key]; } } };
}

async function main() {
  const stillLib = await import("../lib/agent/remote/still");
  const shownStill = (stillLib as Partial<typeof stillLib>).shownStill;
  const pick = async (candidates: string[], blank: ((src: string) => Promise<boolean>) | null, waitMs?: number) => {
    assert.equal(typeof shownStill, "function", "lib/agent/remote/still.ts 에 남길 그림 고르기(shownStill)가 없어요 — 남기는 그림이 판정 없이 넘어가요");
    return shownStill!(candidates, blank, waitMs);
  };
  /** 제품의 기본 한도(ms) — 없으면 0(고치기 전 코드) */
  const limit = (stillLib as Partial<typeof stillLib>).STILL_JUDGE_MS ?? 0;

  await rule("1 고르기 — 그 순간 그림이 한 색이면 사본, 둘 다 한 색이면 그림 없이", async () => {
    const first = judge();
    assert.equal(await pick([FORM, OLDER], first.blank), FORM, "내용이 있는 그 순간 그림은 그대로");
    assert.deepEqual(first.seen, [FORM], "첫 그림이 남으면 사본은 풀어 보지 않는다");
    assert.equal(await pick([WHITE, OLDER], judge().blank), OLDER, "그 순간이 흰 화면이면 떠 둔 사본");
    assert.equal(await pick([WHITE, WHITE_COPY], judge().blank), "", "둘 다 흰 화면이면 그림 없이 남는다");
    assert.equal(await pick(["", OLDER], judge().blank), OLDER, "통로가 먼저 닫혀 그 순간 그림을 못 읽었으면 사본(전과 같다)");
    assert.equal(await pick(["", ""], judge().blank), "", "그림이 하나도 없으면 그림 없이");
    assert.equal(await pick([], judge().blank), "");
    const same = judge();
    assert.equal(await pick([WHITE, WHITE], same.blank), "");
    assert.deepEqual(same.seen, [WHITE], "같은 그림은 한 번만 풀어 본다");
  });

  await rule("2 판정 실패는 그림 그대로 · 그림이 아닌 주소는 남기지 않는다", async () => {
    assert.equal(await pick([FORM], async () => { throw new Error("decode"); }), FORM, "그림을 못 풀면 그대로 남긴다 — 찍힌 화면을 잃지 않는다");
    assert.equal(await pick([WHITE], async () => { throw new Error("no_canvas"); }), WHITE, "판정하지 못한 그림을 비었다고 하지 않는다");
    assert.equal(await pick([FORM], null), FORM, "판정할 수단이 없는 곳(캔버스 없음)에서는 그대로");
    for (const bad of ["blob:https://oneulstart.com/1", "https://example.com/a.jpg", "data:text/html;base64,PGI+", "data:,", "javascript:0"]) {
      assert.equal(await pick([bad], judge().blank), "", `그림 data 주소가 아닌 것은 남기지 않는다: ${bad.slice(0, 24)}`);
    }
    assert.equal(await pick(["blob:gone", FORM], judge().blank), FORM, "그림이 아닌 후보는 건너뛰고 다음 그림");
    // 판정이 끝나지 않아도(그림 풀기가 멈춤) 카드를 기록으로 넘기는 일은 멈추지 않는다 — 한도 뒤 그림 그대로
    assert.ok(limit >= 500 && limit <= 3000, `기본 한도는 사람이 기다릴 만한 시간 안(0.5~3초) — 지금 ${limit}`);
    // SHORT = 이 칸이 고르기에 건네는 한도. 시험이 기다려 주는 시간은 기본 한도의 절반 — 한도가 사라져도, 건넨 한도를 쓰지 않고 기본 한도까지 기다려도 빨강.
    //   (두 타이머는 한 프로세스 안에서 만료 차례대로 돈다 — 기계가 바빠 늦게 깨어나도 차례는 그대로라, 흐른 시간을 재서 비교하는 것과 달리 헛빨강이 나지 않는다)
    const SHORT = 40;
    assert.equal(await within(pick([WHITE], () => new Promise<boolean>(() => undefined), SHORT), limit / 2, "판정이 끝나지 않을 때의 고르기(카드를 기록으로 넘기는 일이 멈추거나, 건넨 한도를 쓰지 않아요)"), WHITE, "판정이 한도 안에 안 끝나면 판정하지 못한 것 — 그림 그대로");
    assert.equal(await pick([WHITE, OLDER], (src) => new Promise<boolean>((resolve) => setTimeout(() => resolve(nameOf(src).startsWith("white")), 5)), limit), OLDER, "한도 안에 끝난 판정은 그대로 쓴다");
    assert.equal(await pick([WHITE], (() => { throw new Error("sync"); }) as unknown as (src: string) => Promise<boolean>, SHORT), WHITE, "판정이 그 자리에서 던져도 그림 그대로");
    // 한도를 건네지 않으면 기본 한도까지 기다린다 — 기본값이 짧아지면(예: 0) 진짜 판정(수 ms~수십 ms)이 끝나기도 전에 '판정하지 못함'으로 넘어가 흰 그림이 그대로 남는다
    const waiting = pick([WHITE], () => new Promise<boolean>(() => undefined));
    const early = await Promise.race([waiting.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), limit / 2))]);
    assert.equal(early, false, "한도를 건네지 않았는데 기본 한도의 절반도 안 돼 '판정하지 못함'으로 넘어가요");
    assert.equal(await within(waiting, limit * 2, "기본 한도 뒤의 고르기"), WHITE, "기본 한도가 지나면 그림 그대로");
  });

  await rule("3 판정은 한 곳 — 캔버스 판정이 blankPixels 를 쓰고 기기 다리도 같은 함수", () => {
    const white = new Uint8ClampedArray(4 * 64).fill(255), ink = new Uint8ClampedArray(4 * 64).fill(255);
    ink[40] = 20; ink[41] = 20; ink[42] = 20;
    assert.equal(blankPixels(white), true, "흰 한 색은 빈 그림");
    assert.equal(blankPixels(ink), false, "점 하나라도 있으면 그림");
    const bridge = code(read("lib/agent/device/bridge.ts")), still = code(read("lib/agent/remote/still.ts"));
    assert.match(bridge, /export const canvasBlankUrl = async \(url: string\): Promise<boolean> => \{[\s\S]*?return blankPixels\(context\.getImageData\(0, 0, width, height\)\.data\);\s*\};/, "캔버스 판정(canvasBlankUrl)이 모든 점을 blankPixels 로 본다");
    assert.match(bridge, /export const canvasBlank: BlankCheck = \(jpeg\) => canvasBlankUrl\(`data:image\/jpeg;base64,\$\{jpeg\}`\);/, "기기 다리의 판정도 같은 캔버스 판정으로 간다");
    // 손님이 자리를 비운 사이(가려진 탭 · 백그라운드) 일이 끝나도 판정은 돌아야 한다 — image.decode() 는 화면을 그리지 않는 동안 끝나지 않는다(2026-12-23 실측 8초 넘게)
    const judgeBody = bridge.match(/export const canvasBlankUrl = async \(url: string\): Promise<boolean> => \{([\s\S]*?)\n\};/)?.[1] ?? "";
    assert.ok(judgeBody.includes("image.onload = () => resolve();") && judgeBody.includes("image.onerror = () => reject("), "캔버스 판정은 그림이 실리기(load)를 기다린다 · 못 실으면 던진다(그림 그대로)");
    assert.ok(!judgeBody.includes(".decode("), "캔버스 판정이 image.decode() 를 기다려요 — 화면을 그리지 않는 동안 판정이 끝나지 않아요");
    assert.match(still, /import \{ canvasBlankUrl \} from "\.\.\/device\/bridge";/, "남길 그림 고르기가 같은 캔버스 판정을 쓴다");
    assert.match(still, /blank: StillBlank \| null = typeof document === "undefined" \? null : canvasBlankUrl/, "브라우저에서는 늘 판정한다(기본값)");
    const calls = APP_FILES.flatMap((path) => codeLines(path).flatMap((line) => [...line.matchAll(/(?<!function )\bblankPixels\(/g)].map(() => path)));
    assert.deepEqual(calls, ["lib/agent/device/bridge.ts"], "점 판정을 부르는 곳은 캔버스 판정 하나 — 다른 기준이 따로 생기지 않는다");
    assert.deepEqual(filesWith("BLANK_SPREAD =").sort(), ["lib/agent/device/bridge.ts"], "기준 값(BLANK_SPREAD)도 한 곳");
  });

  await rule("4 남기는 두 길이 모두 고르기를 거친다 — 고르지 않은 그림을 기록으로 넘기지 않는다", () => {
    const card = code(read("components/agent-run-card.tsx"));
    const handoffs = card.split("\n").filter((line) => /notify\.current\.on(?:Approved|Kept)\?\.\(/.test(line) && /\bthumb\b/.test(line));
    assert.ok(handoffs.length >= 2, `그림을 기록으로 넘기는 줄(답한 승인 카드 · 끝난 브라우저 카드)을 찾지 못했어요 — ${handoffs.length}줄`);
    for (const line of handoffs) assert.ok(line.includes(".then((exact) => shownStill([exact, copy])).then((thumb) => notify.current.on"), `고르기를 거치지 않고 그림을 넘겨요: ${line.trim().slice(0, 110)}`);
    assert.ok(handoffs.some((line) => line.includes("stillFrame(live ?? \"\")") && line.includes("notify.current.onApproved?.(")), "답한 승인 카드");
    assert.ok(handoffs.some((line) => line.includes("stillFrame(lastFrame.current)") && line.includes("notify.current.onKept?.(")), "끝난 브라우저 카드");
    assert.ok(!card.includes("exact || copy"), "판정 없는 옛 고르기(exact || copy)가 남아 있어요");
  });

  await rule("5 기록의 두 문은 판정을 거친 꼴만 받는다 — 그 꼴은 고르기 한 곳에서만 만든다", () => {
    assert.match(code(read("lib/agent/remote/still.ts")), /export type ShownStill = string & \{ readonly \[shown\]: true \};/, "판정을 거친 그림의 꼴");
    assert.match(code(read("lib/artifacts/capture-client.ts")), /export function keepCapture\(input: \{ cardId: string; title: string; image: ShownStill; planId: string \| null \}\): void \{/, "모음함 캡처 문");
    const cards = code(read("app/plan/talk/TalkCards.tsx"));
    assert.match(cards, /const APPROVAL_THUMBS = new Map<string, ShownStill>\(\);/, "남은 카드 썸네일을 두는 곳");
    assert.match(cards, /export const rememberApprovalThumb = \(cardId: string, thumb: ShownStill\) => \{/, "남은 카드 썸네일 문");
    assert.match(code(read("lib/talk/browser-card.ts")), /export type KeptBrowser = \{ kind: "browser"; title: string; emoji\?: string; line: string; thumb\?: ShownStill; ended\?: RunEnd \};/, "기록에 넘기는 브라우저 카드");
    assert.match(code(read("components/agent-run-card.tsx")), /export type AgentApproved = Omit<ApprovalView, "thumb"> & \{ thumb\?: ShownStill; chosen: ApprovalChoice;/, "기록에 넘기는 승인 카드");
    assert.deepEqual(filesWith("as ShownStill"), ["lib/agent/remote/still.ts"], "그 꼴을 만드는 곳(as ShownStill)은 고르기 하나 — 다른 곳에서 판정 없이 꼴만 입히지 않는다");
    assert.equal(code(read("lib/agent/remote/still.ts")).split("as ShownStill").length - 1, 1, "고르기 안에서도 한 번만");
    assert.deepEqual(filesWith("CAPTURES_PATH").sort(), ["lib/artifacts/capture-client.ts"], "모음함으로 그림을 보내는 문은 keepCapture 하나");
    // 주소를 글자로 적어 직접 보내는 길도 없다 — 설명 글이 아닌 줄에 주소 글자가 있는 곳은 문(주소를 정하는 한 줄)과 AI 동의 길 목록(길 이름만 · 보내지 않는다)뿐
    const literal = APP_FILES.flatMap((path) => codeLines(path).filter((line) => line.includes(CAPTURES_PATH)).map((line) => {
      const text = line.trim();
      if (text === `export const CAPTURES_PATH = "${CAPTURES_PATH}";`) return `${path} — 주소를 정하는 줄`;
      if (text.startsWith(`{ path: "${CAPTURES_PATH}", why: "`) && text.endsWith(" },")) return `${path} — 동의 길 목록`;
      return `${path} — 그 밖: ${text.slice(0, 80)}`;
    })).sort();
    assert.deepEqual(literal, ["lib/artifacts/capture-client.ts — 주소를 정하는 줄", "lib/consent/ai-routes.ts — 동의 길 목록"], "캡처 주소를 글자로 적은 줄이 늘었어요 — 모음함으로는 keepCapture 로만 보낸다");
    const talk = code(read("app/plan/talk/Talk.tsx"));
    for (const line of [
      "if (card.thumb) rememberApprovalThumb(cardId, card.thumb);",
      "if (shots.current && card.thumb) keepCapture({ cardId, title: card.title, image: card.thumb, planId: plan.current });",
      "if (card.kind === \"browser\" && card.thumb) rememberApprovalThumb(cardId, card.thumb);",
      "if (shots.current && card.kind === \"browser\" && card.thumb) keepCapture({ cardId, title: card.title, image: card.thumb, planId: plan.current });",
    ]) assert.ok(talk.includes(line), `대화 화면은 카드가 넘긴 그림만, 있을 때만 문에 건넨다: ${line.slice(0, 60)}`);
    assert.equal(codeLines("app/plan/talk/Talk.tsx").join("\n").split("keepCapture(").length - 1, 2, "대화 화면이 모음함으로 보내는 곳은 이 둘");
    assert.deepEqual(APP_FILES.filter((path) => codeLines(path).some((line) => /\bkeepCapture\(/.test(line) && !line.includes("export function keepCapture("))).sort(), ["app/plan/talk/Talk.tsx"], "모음함 문을 부르는 곳은 대화 화면 하나");
    assert.deepEqual(APP_FILES.filter((path) => codeLines(path).some((line) => /\brememberApprovalThumb\(/.test(line))).sort(), ["app/plan/talk/Talk.tsx"], "남은 카드 썸네일 문을 부르는 곳도 대화 화면 하나");
  });

  await rule("6 끝까지 — 흰 화면으로 끝난 일은 그림 없이 남고 모음함으로 가지 않는다", async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => { sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> }); return new Response("{}"); }) as typeof fetch;
    try {
      /** 대화 화면이 하는 그대로(Talk.tsx kept) — 그림이 있을 때만 모음함 문에 건넨다 */
      const finish = async (exact: string, copy: string) => {
        const kept = keptBrowserCard({ title: "주문 내역 확인", line: "" }, { status: "done", where: "server" }, await pick([exact, copy], judge().blank));
        if (kept.thumb) keepCapture({ cardId: "c1", title: kept.title, image: kept.thumb, planId: null });
        return kept;
      };
      const white = await finish(WHITE, WHITE_COPY);
      assert.equal("thumb" in white, false, "흰 화면으로 끝난 일의 카드는 그림 없이 남는다");
      assert.equal(sent.length, 0, "흰 그림은 모음함으로 가지 않는다");
      const real = await finish(FORM, OLDER);
      assert.equal(real.thumb, FORM, "내용이 있는 화면은 남는다");
      assert.deepEqual(sent.map((item) => [item.url, item.body.image, item.body.title]), [[CAPTURES_PATH, FORM, "주문 내역 확인"]], "그 그림이 모음함으로 간다");
      const late = await finish(WHITE, OLDER);
      assert.equal(late.thumb, OLDER, "그 순간이 흰 화면이어도 떠 둔 사본이 내용 있는 화면이면 그 화면이 남는다");
    } finally { globalThis.fetch = realFetch; }
  });

  await rule("7 캔버스 판정을 실제로 돌린다 — 그림이 실린 뒤 캔버스에 그려 모든 점을 읽는다", async () => {
    const bridgeLib = await import("../lib/agent/device/bridge");
    const { canvasBlankUrl, canvasBlank } = bridgeLib as Partial<typeof bridgeLib>;
    assert.equal(typeof canvasBlankUrl, "function", "lib/agent/device/bridge.ts 에 data 주소를 받는 캔버스 판정(canvasBlankUrl)이 없어요");
    assert.equal(typeof shownStill, "function", "lib/agent/remote/still.ts 에 남길 그림 고르기(shownStill)가 없어요");
    // 캔버스의 처음 크기(300×150)보다 큰 그림 — 캔버스를 그림 크기로 맞추지 않으면 드러난다
    const W = 320, H = 160;
    const screen = fakeScreen(new Map<string, Dots | "broken">([
      [pic("blank-white"), dots(W, H, 255)], [pic("blank-black"), dots(W, H, 0)], [pic("blank-gray"), dots(W, H, 128)],
      [pic("dot-last"), dots(W, H, 255, [[W - 1, H - 1]])], [pic("dot-first"), dots(W, H, 255, [[0, 0]])],
      [pic("form"), dots(W, H, 255, Array.from({ length: 40 }, (_, at): [number, number] => [100 + at, 80]))],
      [pic("broken"), "broken"],
    ]));
    try {
      const blank = (name: string) => within(canvasBlankUrl!(pic(name)), limit, `캔버스 판정(${name})`);
      for (const name of ["blank-white", "blank-black", "blank-gray"]) assert.equal(await blank(name), true, `한 색 그림은 빈 그림: ${name}`);
      assert.equal(await blank("form"), false, "내용이 있는 화면은 빈 그림이 아니다 — 캔버스에 그린 뒤 읽는다(그리지 않으면 모든 그림이 빈 그림으로 보여 썸네일 · 캡처가 다 사라진다)");
      assert.equal(await blank("dot-last"), false, "마지막 점 하나만 달라도 빈 그림이 아니다 — 그림 크기대로 모든 점을 읽는다");
      assert.equal(await blank("dot-first"), false, "첫 점 하나만 달라도 빈 그림이 아니다");
      await assert.rejects(canvasBlankUrl!(pic("broken")), "못 푸는 그림은 던진다 — 부르는 쪽이 그림 그대로 둔다");
      // 기기 다리의 판정(base64 JPEG)도 같은 길로
      const device = (name: string) => within(canvasBlank!(Buffer.from(name).toString("base64")), limit, `기기 다리 판정(${name})`);
      assert.equal(await device("blank-white"), true, "기기가 찍은 흰 그림은 빈 그림");
      assert.equal(await device("form"), false, "기기가 찍은 내용 있는 그림은 빈 그림이 아니다");
      // 제품이 부르는 그대로(판정 · 한도를 건네지 않는다 — components/agent-run-card.tsx) — 고르기가 진짜 캔버스 판정을 기본으로 쓰고, 판정이 끝날 만큼 기다린다
      const choose = (names: string[]) => within(shownStill!(names.map(pic)), limit * 4, `기본 인자의 고르기(${names.join(" · ")})`);
      assert.equal(await choose(["blank-white", "form"]), pic("form"), "그 순간이 흰 화면이면 내용 있는 사본이 남는다");
      assert.equal(await choose(["form", "blank-white"]), pic("form"), "내용 있는 그 순간 그림은 그대로");
      assert.equal(await choose(["blank-white", "blank-black"]), "", "둘 다 한 색이면 그림 없이");
      assert.equal(await choose(["broken", "form"]), pic("broken"), "못 푸는 그림은 판정하지 못한 것 — 그대로 남긴다");
      screen.state.canvas = false;
      await assert.rejects(canvasBlankUrl!(pic("form")), "캔버스를 못 쓰면 던진다");
      assert.equal(await choose(["blank-white"]), pic("blank-white"), "캔버스를 못 쓰면 판정하지 못한 것 — 그림 그대로");
    } finally { screen.remove(); }
  });

  finished = true;
  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n남기는 그림 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
