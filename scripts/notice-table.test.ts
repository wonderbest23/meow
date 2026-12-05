import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ELAPSED_WORDS, NOTICE_ACTS, NOTICE_DEFAULT_KEY, NOTICE_FRAMES, NOTICE_SLOTS, NOTICE_SLOT_DEFAULTS, NOTICE_TABLE, NOTICE_TABLE_KEYS, WORK_CARD_TEXT, elapsedText, fillNotice, isNoticeKey, pushText, renderNotice, runStatusBadge, runStatusRow, type NoticeRow, type NoticeVars } from "../lib/notice/table";
import { NOTICE_OUTSIDE_SWITCH, outsideEnabled, outsidePayload, postToDevice, sendOutside } from "../lib/notice/outside";
import { NOTICE_KEYS, NOTICE_TONE, WORK_NOTICE_TEXT, isNeedKey } from "../lib/notify-work/content";

/*
 * 알림 자료 표 규칙(2026-12-05 사장님: "알아서 확장되는 형태로 … 매번 시나리오가 달라질 테니") — 틀은 셋, 글은 표 한 곳(lib/notice/table.ts).
 *   ① 화면 코드에 알림 글을 직접 적지 않고 표에서만 읽는다
 *   ② 표의 모든 줄이 세 틀 중 하나로 그려지고 빈 칸 · 안 채워진 {칸}이 없다
 *   ③ 표에 없는 열쇠 · 모르는 일 종류가 와도 기본 줄로 그려진다(깨지지 않음)
 *   ④ 손님 손이 필요한 줄은 반드시 단추가 있다
 *   ⑤ 375px 넘침 — 화면 쪽은 scripts/ui-rules.d/notice-frames.mjs(확인 화면 /dev/notice-frames). 여기서는 그 화면이 표의 모든 줄을 그리는지만
 *   앱 밖 길 — 연결 자리만, 스위치 기본 꺼짐 · 웹은 아무것도 안 함
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
async function rule(name: string, body: () => void | Promise<void>) { await body(); console.log(`  ok ${name}`); }
const rows = NOTICE_TABLE_KEYS.map((key) => [key, NOTICE_TABLE[key] as NoticeRow] as const);
/** 표에서 손님이 읽는 글 전부 */
const TABLE_TEXTS = new Set<string>([
  ...rows.flatMap(([, row]) => [row.title, row.body, row.meta, row.note, row.badge, ...row.buttons.map((button) => button.label), ...(row.push ? Object.values(row.push) : [])]),
  ...Object.values(WORK_CARD_TEXT), ...Object.values(ELAPSED_WORDS), ...Object.values(NOTICE_SLOT_DEFAULTS),
].filter((text): text is string => typeof text === "string" && text.length > 0));
const literals = (source: string, text: string) => [`"${text}"`, `'${text}'`, `\`${text}\``, `>${text}<`].some((quoted) => source.includes(quoted));
const walk = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((name) => {
  const path = join(dir, name);
  return statSync(join(ROOT, path)).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
});
const LONG: NoticeVars = { title: "강남구 상가 임대차 계약서 초안을 세 군데 부동산 사이트에서 비교해 정리하기", step: "세 번째 사이트에서 보증금을 옮기는 중", elapsed: elapsedText(754_000), site: "example.test" };

async function main() {

await rule("① 알림을 그리는 화면 코드(틀 부품 · 대화 안 작업 카드)에는 표의 글이 한 글자도 적혀 있지 않고, 표에서 읽는다", () => {
  for (const file of ["components/notice-frame.tsx", "components/agent-run-card.tsx", "app/dev/notice-frames/NoticeFramesFixture.tsx"]) {
    const source = uncomment(read(file));
    assert.match(source, /from "(\.\.\/)+lib\/notice\/table"/, `${file}: 알림 자료 표를 읽는다`);
    for (const text of TABLE_TEXTS) if (!text.includes("{")) assert.ok(!literals(source, text), `${file}: 표의 글 "${text}"을 직접 적었어요 — lib/notice/table.ts 에서 읽어 주세요`);
  }
  const card = uncomment(read("components/agent-run-card.tsx"));
  assert.ok(!/STATUS_LABEL|APPROVE_LABEL|ANSWER_LABEL/.test(card), "작업 카드의 옛 글 상수가 남아 있지 않다");
  assert.match(card, /status \? runStatusBadge\(status\) : WORK_CARD_TEXT\.loadingBadge/, "상태 알약 = 표의 badge");
  // 손님 화면 코드 전체 — 표의 긴 글(8자 이상 · 칸 없음)이 다른 곳에 따로 적혀 있지 않다. 운영자 화면(app/admin)은 손님 알림이 아니라 뺀다
  const files = ["app", "components", "lib"].flatMap(walk).filter((file) => !file.startsWith("lib/notice/") && !file.startsWith("app/admin/"));
  for (const file of files) {
    const source = uncomment(read(file));
    for (const text of TABLE_TEXTS) if (text.length >= 8 && !text.includes("{")) assert.ok(!literals(source, text), `${file}: 알림 글 "${text}"을 직접 적었어요 — lib/notice/table.ts 에서 읽어 주세요`);
  }
});

await rule("② 표의 모든 줄이 세 틀 중 하나로 그려지고 빈 칸 · 안 채워진 {칸} · 모르는 칸이 없다", () => {
  assert.ok(rows.length >= 12);
  for (const [key, row] of rows) {
    assert.ok((NOTICE_FRAMES as readonly string[]).includes(row.frame), `${key}: 틀 ${row.frame}`);
    for (const text of [row.title, row.body, row.meta, row.note, row.badge, ...row.buttons.map((button) => button.label)]) {
      if (text === undefined) continue;
      assert.ok(text.trim().length > 0, `${key}: 빈 글`);
      for (const [, slot] of text.matchAll(/\{(\w+)\}/g)) assert.ok((NOTICE_SLOTS as readonly string[]).includes(slot), `${key}: 모르는 칸 {${slot}}`);
    }
    for (const button of row.buttons) assert.ok((NOTICE_ACTS as readonly string[]).includes(button.act), `${key}: 모르는 단추 일 ${button.act}`);
    if (row.frame === "dialog") assert.equal(row.buttons.length, 2, `${key}: 가운데 창은 단추 둘`);
    if (row.frame === "progress") assert.ok(row.meta && row.note, `${key}: 진행 카드는 흐른 시간 · '그동안' 줄이 있다`);
    for (const vars of [{}, LONG, { title: "   ", step: "\n" }] as NoticeVars[]) for (const hidden of [false, true]) {
      const notice = renderNotice(key, vars, { hidden });
      assert.equal(notice.key, key); assert.equal(notice.frame, row.frame);
      for (const text of [notice.title, notice.body, notice.meta ?? "x", notice.note ?? "x"]) {
        assert.ok(text.trim().length > 0, `${key}: 채운 뒤 빈 글(${JSON.stringify(vars)})`);
        assert.ok(!/[{}]/.test(text), `${key}: 안 채워진 칸 "${text}"`);
      }
      if (hidden) for (const value of Object.values(LONG)) assert.ok(![notice.title, notice.body, notice.meta].some((text) => text?.includes(value!)), `${key}: 숨김인데 칸 값이 드러나요`);
    }
  }
  // 앱 밖 글(작업 알림 문구 표)도 이 표에서 나오고, 칸이 없다
  for (const key of NOTICE_KEYS) {
    assert.ok(isNoticeKey(key) && NOTICE_TABLE[key].outside, `작업 알림 ${key} 줄이 표에 있고 앱 밖으로 간다`);
    assert.deepEqual(WORK_NOTICE_TEXT[key], pushText(key), `${key}: 작업 알림 글 = 표의 push 칸`);
    for (const text of Object.values(WORK_NOTICE_TEXT[key])) assert.ok(text.trim() && !/[{}]/.test(text), `${key}: 앱 밖 글 "${text}"`);
  }
  assert.match(read("lib/notify-work/content.ts"), /pushText\(key\)/, "작업 알림 글이 표에서 만들어진다(따로 적지 않는다)");
  assert.equal(elapsedText(3_000), ELAPSED_WORDS.justNow); assert.equal(elapsedText(42_000), "42초째"); assert.equal(elapsedText(754_000), "12분째");
  assert.equal(elapsedText(3_600_000), "1시간째"); assert.equal(elapsedText(3_900_000), "1시간 5분째"); assert.equal(elapsedText(Number.NaN), ELAPSED_WORDS.justNow); assert.equal(elapsedText("x"), ELAPSED_WORDS.justNow);
});

await rule("③ 표에 없는 열쇠 · 모르는 일 종류 · 이상한 값이 와도 기본 줄로 그려진다", () => {
  for (const key of ["no_such_key", "", undefined, null, 42, {}, "__proto__", "toString", "constructor"]) {
    const notice = renderNotice(key);
    assert.equal(notice.key, NOTICE_DEFAULT_KEY, `${String(key)} → 기본 줄`);
    assert.equal(notice.title, NOTICE_SLOT_DEFAULTS.title);
    assert.ok(notice.body && !/[{}]/.test(notice.title + notice.body));
  }
  // 일 종류를 모르는 범용 일 — 제목만 있으면 돈다
  assert.equal(renderNotice("weird_kind_of_job", { title: "거래처 세 곳에 납품 일정 묻기" }).title, "거래처 세 곳에 납품 일정 묻기");
  assert.equal(renderNotice("running", { title: "거래처 세 곳에 납품 일정 묻기" }).body, NOTICE_SLOT_DEFAULTS.step, "걸음이 없으면 '생각 중…'");
  assert.equal(fillNotice("{title} {nope}", {}), NOTICE_SLOT_DEFAULTS.title, "모르는 칸은 지운다");
  assert.ok(fillNotice("{title}", { title: "가".repeat(300) }).length <= 60, "긴 값은 자른다");
  assert.equal(fillNotice("{step}", { step: "한 줄\n두 줄\u0000" }), "한 줄 두 줄", "줄바꿈 · 제어 글자로 칸을 만들지 못한다");
  for (const status of ["running", "needs_human", "done", "failed", "stopped", "queued", "", "weird"]) assert.ok(runStatusBadge(status).length > 0, `${status}: 알약 글`);
  assert.equal(runStatusBadge("weird"), runStatusBadge("running"), "모르는 상태는 진행 줄");
  // 작업 카드의 예전 알약 글 그대로(손님에게 보이는 글은 바뀌지 않았다)
  assert.deepEqual(["running", "needs_human", "done", "failed", "stopped"].map(runStatusBadge), ["진행 중", "직접 하실 차례", "완료", "멈춤", "멈춤"]);
  assert.equal(runStatusRow("needs_human"), "need_takeover");
});

await rule("④ 손님 손이 필요한 줄은 반드시 단추가 있다 — 작업 알림의 '사람 필요' 줄과 같고 색조도 같다", () => {
  for (const [key, row] of rows) {
    if (row.needsHand) assert.ok(row.buttons.length > 0, `${key}: 손님 손이 필요한데 단추가 없어요`);
    if (row.needsHand) assert.equal(renderNotice(key).buttons.length, row.buttons.length);
  }
  for (const key of NOTICE_KEYS) {
    const row: NoticeRow = NOTICE_TABLE[key];
    assert.equal(row.needsHand, isNeedKey(key), `${key}: 손님 차례 = 작업 알림의 사람 필요`);
    assert.equal(row.tone === "success" ? "plain" : row.tone, NOTICE_TONE[key].tone, `${key}: 색조가 작업 알림 색조와 같다`);
    if (NOTICE_TONE[key].action) assert.ok(row.buttons.some((button) => button.label === NOTICE_TONE[key].action && button.act === "open"), `${key}: [확인하기] = 화면 열기`);
  }
});

await rule("⑤ 확인 화면 · 틀 부품 — 표의 모든 줄 + 모르는 열쇠를 그리고, 새 디자인 없이 기존 부품 생김새를 쓴다", () => {
  const fixture = read("app/dev/notice-frames/NoticeFramesFixture.tsx"), page = read("app/dev/notice-frames/page.tsx"), frame = uncomment(read("components/notice-frame.tsx"));
  assert.match(fixture, /\[\.\.\.NOTICE_TABLE_KEYS, "no_such_key"\]/, "표의 모든 줄 + 표에 없는 열쇠");
  assert.match(page, /if \(!syntheticPreviewEnabled\(\)\) notFound\(\);/, "운영에서는 404");
  assert.deepEqual([...frame.matchAll(/from "\.\/([\w-]+\.module\.css)"/g)].map((m) => m[1]), ["agent-run-card.module.css"], "틀은 대화 안 작업 카드 생김새 그대로(새 CSS 없음)");
  assert.match(frame, /askConfirm\(/, "가운데 창 = 기존 확인창");
  assert.match(frame, /<TalkPill /, "단추 = 대화 카드 단추 부품");
  const rule5 = read("scripts/ui-rules.d/notice-frames.mjs");
  assert.match(rule5, /for \(const at of \[375, 412\]\)/, "화면 규칙이 375 · 412 에서 본다");
  assert.match(rule5, /\/dev\/notice-frames/);
});

await rule("앱 밖 길 — 연결 자리만: 스위치 기본 꺼짐 · 웹은 아무것도 안 함 · 앱은 기기 부품 다리로(아직 다리 없음)", async () => {
  assert.equal(NOTICE_OUTSIDE_SWITCH, "NEXT_PUBLIC_NOTICE_OUTSIDE");
  assert.equal(outsideEnabled(undefined), false, "값이 없으면 꺼짐"); assert.equal(outsideEnabled("0"), false); assert.equal(outsideEnabled("true"), false); assert.equal(outsideEnabled("1"), true);
  assert.ok(!/NEXT_PUBLIC_NOTICE_OUTSIDE/.test(read(".env.example") + read(".env.production")), "운영 환경 파일에서 켜 두지 않았다");
  const running = renderNotice("running", LONG);
  let posted = 0;
  const post = async () => { posted++; return true; };
  assert.deepEqual(await sendOutside(running, { post, platform: () => "ios" }), { sent: false, why: "switch_off" }, "기본은 꺼짐(이 시험 환경에 스위치 값 없음)");
  assert.deepEqual(await sendOutside(running, { enabled: true, platform: () => null, post }), { sent: false, why: "web" }, "웹 = 아무것도 안 함");
  assert.deepEqual(await sendOutside(renderNotice("read_elsewhere"), { enabled: true, platform: () => "ios", post }), { sent: false, why: "not_outside" });
  assert.deepEqual(await sendOutside(running, { enabled: true, platform: () => "android", post: async () => false }), { sent: false, why: "no_bridge" });
  assert.equal(posted, 0, "꺼짐 · 웹 · 앱 밖이 아닌 줄은 다리를 부르지도 않는다");
  let got: unknown = null;
  assert.deepEqual(await sendOutside(running, { enabled: true, platform: () => "ios", post: async (input) => { got = input; return true; } }), { sent: true });
  assert.deepEqual(got, outsidePayload(running));
  assert.deepEqual(got, { key: "running", frame: "progress", title: running.title, body: running.body, meta: running.meta, tone: "plain", buttons: [] }, "표가 채운 글 그대로 넘긴다");
  assert.equal(await postToDevice(outsidePayload(running)), false, "아직 앱 부품에 알림 메서드가 없다 — 다리 자리는 아무것도 하지 않는다");
  assert.ok(!/notice/.test(read("lib/native-device.ts")), "앱 부품 타입 표에 없는 메서드를 부르지 않는다(네이티브를 지을 때 함께 더한다)");
});

console.log("notice-table ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
