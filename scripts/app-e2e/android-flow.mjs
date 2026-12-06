#!/usr/bin/env node
/*
 * 안드로이드 앱 한 바퀴 — 아이폰 시험(mobile/e2e-ios/OneulE2EUITests/AppFlowTests.swift)과 같은 단계 · 같은 기록 모양을 adb + uiautomator 로.
 * scripts/app-e2e/run.sh android 가 시험 빌드를 깔고 시험 서버를 띄운 뒤 부른다(혼자 부르지 않는다):
 *   ADB=<adb> ANDROID_SERIAL=<에뮬레이터> E2E_OUT=<기기 폴더> E2E_PACKAGE=com.oneulstart.app node scripts/app-e2e/android-flow.mjs
 * 찾기: uiautomator 화면 목록(WebView 안 요소는 접근성 이름이 text 또는 content-desc 로 나온다)에서 이름으로 찾아 가운데를 누른다.
 * 한글 넣기: adb 의 input text 는 한글을 못 넣는다 — 이 Mac 의 클립보드에 넣고(osascript) 붙여넣기 키(279)를 보낸다(에뮬레이터는 Mac 클립보드를 같이 쓴다). 넣은 값을 화면 목록에서 확인한다.
 * 결과: E2E_OUT/steps.jsonl · <번호>-<이름>.png — run.sh 가 report.md 로 묶는다. 실패하면 그 단계 화면(<번호>-실패.png)을 남기고 1로 끝난다.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ADB = process.env.ADB || "adb";
const SERIAL = process.env.ANDROID_SERIAL;
const OUT = process.env.E2E_OUT;
const PKG = process.env.E2E_PACKAGE || "com.oneulstart.app";
if (!SERIAL || !OUT) { console.error("ANDROID_SERIAL · E2E_OUT 가 필요해요 — scripts/app-e2e/run.sh android 로 돌려 주세요"); process.exit(64); }
mkdirSync(OUT, { recursive: true });

const BUSINESS = process.env.E2E_BUSINESS || "동네에서 수제 쿠키 가게를 열고 싶어요";
const SHOP_ASK = "https://dalbit.example/ 에서 주문 내역 확인해 줘";
// 가짜 AI 답의 고정 꼬리표(scripts/synthetic-e2e/fake-anthropic.mjs talkScript) — 대화는 범용이라(계획서는 옵션) 첫 답은 확인 카드가 아니라 말풍선
const AI_MARK = "(미리보기 가짜 AI)";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const adb = (...args) => execFileSync(ADB, ["-s", SERIAL, ...args], { maxBuffer: 64 << 20 });
const shell = (...args) => adb("shell", ...args).toString();

class Fail extends Error {}

// ── 화면 목록 ──
const ENTITY = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decode = (text) => text.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (_, code) => code[0] === "#" ? String.fromCodePoint(code[1] === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : ENTITY[code] ?? _);
function dump() {
  shell("uiautomator", "dump", "/sdcard/oneul-e2e-ui.xml");
  const xml = adb("exec-out", "cat", "/sdcard/oneul-e2e-ui.xml").toString("utf8");
  return [...xml.matchAll(/<node\b([^>]*?)\/?>/g)].map((hit) => {
    const attrs = Object.fromEntries([...hit[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]));
    const box = (attrs.bounds ?? "").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)?.slice(1).map(Number) ?? [0, 0, 0, 0];
    return { text: (attrs.text ?? "").trim(), desc: (attrs["content-desc"] ?? "").trim(), cls: attrs.class ?? "", box, x: Math.round((box[0] + box[2]) / 2), y: Math.round((box[1] + box[3]) / 2) };
  });
}
const named = (label) => (nodes) => nodes.find((node) => (node.text === label || node.desc === label) && node.box[2] > node.box[0]);
const containing = (part) => (nodes) => nodes.find((node) => (node.text.includes(part) || node.desc.includes(part)) && node.box[2] > node.box[0]);
const composer = (nodes) => nodes.find((node) => node.cls === "android.widget.EditText");

async function wait(find, what, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const hit = find(dump());
    if (hit) return hit;
    if (Date.now() > end) throw new Fail(`'${what}'이(가) ${Math.round(ms / 1000)}초 안에 보이지 않았어요`);
    await sleep(700);
  }
}
async function gone(find, what, ms = 10_000) {
  const end = Date.now() + ms;
  while (find(dump())) { if (Date.now() > end) throw new Fail(`'${what}'이(가) ${Math.round(ms / 1000)}초가 지나도 사라지지 않았어요`); await sleep(500); }
}
async function tap(find, what, ms) { const node = await wait(find, what, ms); shell("input", "tap", String(node.x), String(node.y)); await sleep(500); return node; }
async function press(find, what) { const node = await wait(find, what); shell("input", "swipe", String(node.x), String(node.y), String(node.x), String(node.y), "900"); await sleep(600); }

/** 한글 넣기 — Mac 클립보드 → 붙여넣기 키 */
async function typeInComposer(text) {
  await tap(composer, "입력창");
  execFileSync("osascript", ["-e", `set the clipboard to ${JSON.stringify(text)}`]);
  await sleep(400);
  shell("input", "keyevent", "279");
  await sleep(800);
  const box = composer(dump());
  if (!box?.text.includes(text.slice(0, 6))) throw new Fail(`입력창에 글이 들어가지 않았어요(지금 값: ${(box?.text ?? "").slice(0, 40)}) — 에뮬레이터의 클립보드 공유가 꺼져 있으면 붙여넣기가 안 돼요`);
}

// ── 기록 ──
const write = (row) => appendFileSync(join(OUT, "steps.jsonl"), `${JSON.stringify(row)}\n`);
const slug = (title) => title.replace(/[/ ]/g, "-").replace(/'/g, "");
function shot(name) { const file = `${name}.png`; writeFileSync(join(OUT, file), adb("exec-out", "screencap", "-p")); return file; }

const STEPS = [
  ["01", "앱 열기", async () => {
    shell("am", "force-stop", PKG);
    shell("monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1");
    await wait((nodes) => nodes.find((node) => node.cls === "android.webkit.WebView"), "웹 화면", 30_000);
  }],
  ["02", "합성 로그인 - 들어가기 전 AI 동의 단계 - 대화 화면", async () => {
    // 동의 기록이 없는 계정은 대화 화면 대신 동의 단계(한 화면 · 시트 아님)를 먼저 본다(2026-12-06). 체크하고 [동의하고 시작] → 대화 화면
    await wait(named("동의하고 시작"), "AI 국외 이전 동의 단계(들어가기 전)", 60_000);
    await tap(containing("AI 국외 이전"), "동의 체크 줄(이름 글자를 누르면 체크된다 — 화면 순서상 › 문서 링크보다 앞)");
    await tap(named("동의하고 시작"), "동의하고 시작");
    await wait(named("대화"), "아래 탭 '대화'", 60_000);
    await wait(composer, "입력창");
    await wait(containing("어디까지 알아서 할까요"), "첫 인사의 자율 단계 질문");
  }],
  ["03", "대화 탭", async () => { await tap(named("대화"), "아래 탭 '대화'"); await wait(composer, "입력창"); }],
  ["04", "사업 한 문장 입력", async () => { await typeInComposer(BUSINESS); }],
  ["05", "보내기 - 동의 창 없이 바로 보냄", async () => { await tap(named("보내기"), "보내기 단추"); await wait(containing(BUSINESS.slice(0, 8)), "보낸 손님 말풍선", 20_000); }],
  ["06", "AI 답", async () => {
    await wait(containing(AI_MARK), "AI 답 말풍선", 60_000);
    await gone(named("동의하고 시작"), "AI 동의 카드");
    await wait(containing(BUSINESS.slice(0, 8)), "보낸 손님 말풍선", 5_000);
  }],
  ["07", "탭 1 대화", async () => { await tap(named("대화"), "아래 탭 '대화'"); await wait(containing(AI_MARK), "대화 기록(AI 답 말풍선)", 10_000); }],
  ["08", "탭 2 둘러보기", async () => { await tap(named("둘러보기"), "아래 탭 '둘러보기'"); await wait((nodes) => nodes.find((node) => node.text === "둘러보기"), "둘러보기 제목"); }],
  ["09", "탭 3 사람", async () => { await tap(named("사람"), "아래 탭 '사람'"); await wait((nodes) => nodes.find((node) => node.text === "사람"), "사람 제목"); }],
  ["10", "탭 4 보관함", async () => { await tap(named("보관함"), "아래 탭 '보관함'"); await wait((nodes) => nodes.find((node) => node.text === "보관함"), "보관함 제목"); }],
  ["11", "탭 5 내 설정", async () => { await tap(named("내 설정"), "아래 탭 '내 설정'"); await wait(containing("오늘 사용량"), "오늘 사용량 카드"); }],
  ["12", "내 설정 - 어디까지 알아서 할까요", async () => { await tap(containing("어디까지 알아서 할까요"), "설정 줄 '어디까지 알아서 할까요'"); await wait(named("내 설정으로 돌아가기"), "← 내 설정으로 돌아가기"); }],
  ["13", "설정에서 돌아오기", async () => { await tap(named("내 설정으로 돌아가기"), "← 내 설정으로 돌아가기"); await wait(containing("오늘 사용량"), "내 설정 화면"); }],
  ["14", "넘겨받기 시험 - 서버 브라우저 카드", async () => {
    await tap(named("대화"), "아래 탭 '대화'");
    await typeInComposer(SHOP_ASK);
    await tap(named("보내기"), "보내기 단추");
    await wait(named("열기"), "서버 브라우저 카드의 [열기]", 120_000);
    await wait(containing("로그인해 주세요"), "카드 안내 한 줄", 10_000);
  }],
  ["15", "넘겨받기 전체 화면", async () => { await wait(named("나중에"), "알림 묻기 화면", 5_000).then(() => tap(named("나중에"), "알림 묻기 [나중에]"), () => {}); await tap(named("열기"), "[열기]"); await wait(named("대화로 돌아가기"), "넘겨받기 화면의 ← 대화로", 15_000); await sleep(2000); }],
  ["16", "넘겨받기에서 대화로", async () => { await tap(named("대화로 돌아가기"), "← 대화로"); await gone(named("대화로 돌아가기"), "넘겨받기 화면"); await wait(named("열기"), "서버 브라우저 카드(넘겨받기는 계속)", 15_000); }],
  ["17", "말풍선 길게 누르기 메뉴", async () => {
    await press(containing("주문 내역 확인해 줘"), "보낸 손님 말풍선");
    await wait(containing("답장"), "메뉴 [답장]", 5_000);
    await wait(containing("복사"), "메뉴 [복사]", 2_000);
    await wait(containing("되돌리기"), "메뉴 [되돌리기]", 2_000);
  }],
  ["18", "메뉴 닫기", async () => { await tap(named("닫기"), "메뉴 바깥(닫기)"); await gone(containing("되돌리기"), "말풍선 메뉴"); await wait(composer, "입력창"); }],
];

async function main() {
  for (const [id, title] of STEPS) write({ id, title, planned: true });
  const size = shell("wm", "size").match(/(\d+)x(\d+)\s*$/m), density = Number(shell("wm", "density").match(/(\d+)\s*$/m)?.[1] ?? 0);
  if (size && density) write({ meta: true, width: Math.round(Number(size[1]) * 160 / density), height: Math.round(Number(size[2]) * 160 / density), device: SERIAL });
  for (const [id, title, body] of STEPS) {
    const started = Date.now();
    try {
      await body();
      await sleep(800);
      write({ id, title, ok: true, ms: Date.now() - started, shot: shot(`${id}-${slug(title)}`) });
      console.log(`통과 ${id} ${title}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      let file = "";
      try { file = shot(`${id}-실패`); } catch { /* 화면도 못 찍으면 기록만 */ }
      write({ id, title, ok: false, ms: Date.now() - started, shot: file, detail });
      console.error(`실패 ${id} ${title}: ${detail}`);
      process.exit(1);
    }
  }
}
main();
