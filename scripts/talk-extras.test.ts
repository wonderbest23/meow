import assert from "node:assert/strict";
import { lightCss } from "./lib/light-css";
import { readFileSync } from "node:fs";
import { ATTACH_REFUSED, attachmentBlocks, attachmentUploads, fileMetaOf, filesLine, parseTalkAttachments, TALK_ATTACH, TALK_BODY_BYTES } from "../lib/talk/attach";
import type { BusinessStore } from "../lib/talk/business";
import { runTalkTurn, talkMessages, type TalkModel } from "../lib/talk/engine";
import { talkExtrasOn } from "../lib/talk/extras";
import { mergeTalk } from "../lib/talk/history-sync";
import { fetchLinkPreview, firstLink, guardLink, readPreview, type ResolveHost } from "../lib/talk/link-preview";
import { TALK_RULES, talkToolBrief } from "../lib/talk/prompt";
import type { TalkEvent, TalkMessage } from "../lib/talk/protocol";
import { cleanReactions, react, TALK_REACTIONS } from "../lib/talk/reactions";
import { REWIND_BODY } from "../lib/talk/rewind";
import { admitTalkTurn, parseTalkRequest, type TalkAdmissionDeps } from "../lib/talk/service";
import { stopLines, stopWorkTool, type StopOutcome } from "../lib/talk/stop";
import { cleanTalkMessages, talkHistory } from "../lib/talk/storage";
import { TALK_TOOLS, readyTools, type TalkToolContext } from "../lib/talk/tools";
import { AI_CONSENT_EXEMPT } from "../lib/consent/ai-routes";
import { mv } from "../lib/measured/index.mjs";

/*
 * 자율 채팅에 더한 넷 — 참고 앱 실측 · 앱 코드 사실 그대로(저장소 밖 명세 01 · 05 · 10, 대조표 14). 실제 AI 0 · 바깥 연결 0(가짜 fetch · 가짜 이름 풀기).
 *   a) 말로 멈추기    돌고 있는 일이 있을 때만 stop_work · 멈추는 길은 작업 카드 [멈추기]와 같은 함수 · 멈춘 것 · 닫은 것 · 앞으로 안 할 것(완료형)은 도구 결과가 '멈췄다'일 때만 코드가 붙인다 ·
 *                    멈추지 못했으면 완료형 문장이 나가지 않는다 · 화면은 'stopped' 소식으로 일 카드에 멈춤을 적는다(결과 차례가 같은 멈춤을 또 말하지 않게) · 멈춤 단추는 더하지 않는다(실측 3-10)
 *   b) 사진 · 파일    한 번에 20개(앱 코드 사실) · 형식 · 크기(하나 5MB · 모두 6MB) · 모양이 틀리면 통째로 거절 · 운영자만 + 스위치(TALK_EXTRAS_OPEN) · AI 에게는 그 차례에만(그림 · 문서 · 글 블록) ·
 *                    대화 기록에는 이름 · 종류 · 크기만 · 서류 준비도 같은 첨부를 읽는다
 *   c) 길게 누르기    반응 줄(이모지 7개 + 더보기 — 실측 순서) · '선택' 줄 · 손님 말이면 늘 되돌리기(보내기 실패한 말은 빼고) · 반응은 말풍선 단위로 이 기기에 남는다
 *   d) 링크 미리보기  말 안 첫 https 주소 · 서버가 열기 전에 글자 규칙 + 이름이 풀리는 곳 + 리다이렉트마다 다시(사설 · 내부 · 메타데이터 · localhost · 우리 주소 막기) · 4초 · 256KB · HTML 만 ·
 *                    AI 를 부르지 않는 길로 표에 적힘 · 카드 모양은 실측값(lib/talk/measured.json link)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => lightCss(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const M = JSON.parse(read("lib/talk/measured.json"));
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function context(events: TalkEvent[], stop?: () => Promise<StopOutcome>): TalkToolContext {
  return { ownerHash: "owner", planId: null, said: [], store: {} as BusinessStore, remoteAvailable: true, now: () => new Date("2026-12-04T12:00:00Z"), emit: (event) => events.push(event),
    work: { start: async () => ({ ok: false, message: "" }), pending: async () => null, answer: async () => false, ...(stop ? { stop } : {}) } };
}
const textOf = (events: TalkEvent[]) => events.filter((event): event is Extract<TalkEvent, { type: "text" }> => event.type === "text").map((event) => event.text).join("");

const admission = (operator: boolean, env: Record<string, string> = {}): TalkAdmissionDeps => ({ env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", ...env }, isOperator: () => operator, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async () => true });
const identity = { userId: "u1", email: "a@example.com", ownerHash: "owner" };

async function main() {
  /* ───────── a) 말로 멈추기 ───────── */
  await rule("a) stop_work 은 돌고 있는 일이 있을 때만 AI 에게 준다 · 지침의 도구 표와 규칙에 있다 · 멈춤 단추는 없다", () => {
    assert.ok(TALK_TOOLS.includes(stopWorkTool), "도구 표에 stop_work");
    assert.ok(!readyTools(TALK_TOOLS, context([])).some((tool) => tool.name === "stop_work"), "돌고 있는 일이 없으면 주지 않는다");
    assert.ok(readyTools(TALK_TOOLS, context([], async () => ({ ok: true, runId: "r1", closedRequest: false }))).some((tool) => tool.name === "stop_work"), "돌고 있으면 준다");
    assert.match(talkToolBrief(), /- stop_work \| call when work is running/);
    const stop = TALK_RULES.find((item) => item.id === "stop")?.text ?? "";
    assert.match(stop, /Never say that anything was stopped, cancelled or closed unless stop_work returned stopped: true/, "【지침】 도구 결과 없이 멈췄다고 말하지 않는다");
    assert.ok(!/멈추기<\/|aria-label="멈추기"/.test(read("app/plan/talk/Talk.tsx")), "대화 화면에 멈춤 단추를 더하지 않는다(실측 3-10: 일하는 중에도 입력창만)");
  });

  await rule("a) 멈췄으면 — 'stopped' 소식 · 완료형 ② 멈춘 것 · 닫은 것 ③ 앞으로 안 할 것 · 차례 끝", async () => {
    const events: TalkEvent[] = [];
    const ctx = context(events, async () => ({ ok: true, runId: "run-1", closedRequest: true }));
    ctx.turn = { say: [], question: "", cards: 0, tail: [] };
    const out = await stopWorkTool.run!(ctx, {}, "call-1") as { stopped: boolean };
    assert.equal(out.stopped, true);
    assert.deepEqual(events.find((event) => event.type === "stopped"), { type: "stopped", runId: "run-1", line: "말씀하신 대로 멈췄어요." });
    assert.deepEqual(ctx.turn.tail, stopLines({ ok: true, runId: "run-1", closedRequest: true }));
    assert.match(ctx.turn.tail!.join(" "), /하던 일과 기다리던 승인 요청을 멈췄고/, "② 완료형(멈춘 것 · 닫은 요청)");
    assert.match(ctx.turn.tail!.join(" "), /이제 더 진행하지 않아요/, "③ 앞으로 하지 않을 것");
    assert.equal(typeof stopWorkTool.ends === "function" && stopWorkTool.ends(out), true, "멈췄으면 차례 끝");
  });

  await rule("a) 멈추지 못했으면(이미 끝남 · 작업 서버 실패) 완료형 문장 · 소식이 없고 AI 에게 '멈췄다고 말하지 말라'", async () => {
    for (const why of ["not_running", "failed"] as const) {
      const events: TalkEvent[] = [];
      const ctx = context(events, async () => ({ ok: false, why }));
      ctx.turn = { say: [], question: "", cards: 0, tail: [] };
      const out = await stopWorkTool.run!(ctx, {}, "c") as { stopped: boolean; error: string };
      assert.equal(out.stopped, false); assert.match(out.error, /nothing was stopped/);
      assert.ok(!events.length && !ctx.turn.tail!.length, `${why}: 소식 · 완료형 없음`);
      assert.equal(typeof stopWorkTool.ends === "function" && stopWorkTool.ends(out), false, "AI 가 이어서 말한다");
    }
  });

  await rule("a) 엔진 — AI 의 한 줄(① 알았다) 뒤에 완료형 ② ③ 이 새 문단으로 · AI 를 한 번만 부른다 · 멈추지 못하면 '멈췄' 이 엔진 글에 없다", async () => {
    let calls = 0;
    const model: TalkModel = async ({ onText }) => { calls += 1; if (calls === 1) { onText("네, 바로 멈출게요."); return { ok: true, content: [{ type: "text", text: "네, 바로 멈출게요." }, { type: "tool_use", id: "t1", name: "stop_work", input: {} }], calls: [{ id: "t1", name: "stop_work", input: {} }], text: "네, 바로 멈출게요.", stop: "tool_use" } as never; } onText("이미 끝난 일이에요."); return { ok: true, content: [{ type: "text", text: "이미 끝난 일이에요." }], calls: [], text: "이미 끝난 일이에요.", stop: "end_turn" } as never; };
    const ran = async (stop: () => Promise<StopOutcome>) => { const events: TalkEvent[] = []; calls = 0; const result = await runTalkTurn({ message: "그만해 줘", history: [], state: "[지금 사업 상태]" }, { model, system: "", tools: TALK_TOOLS, context: context(events, stop), maxSteps: 4 }); return { events, result }; };
    const ok = await ran(async () => ({ ok: true, runId: "r1", closedRequest: false }));
    assert.equal(calls, 1, "멈췄으면 결과를 다시 주려고 AI 를 부르지 않는다");
    assert.equal(textOf(ok.events), `네, 바로 멈출게요.\n\n${stopLines({ ok: true, runId: "r1", closedRequest: false }).join(" ")}`);
    assert.equal(ok.result.reason, "asked");
    const no = await ran(async () => ({ ok: false, why: "not_running" }));
    assert.ok(!/멈췄|닫았|진행하지 않아요/.test(textOf(no.events)), "멈추지 못했으면 완료형 문장 없음");
  });

  await rule("a) /api/talk — 돌고 있는 일에만 stop 을 달고, 멈추는 길은 작업 카드와 같은 stopAgentRun · 상태 블록에 [돌고 있는 일] · 화면은 stopped 로 일 카드에 멈춤", () => {
    const route = read("app/api/talk/route.ts"), talk = read("app/plan/talk/Talk.tsx");
    assert.match(route, /\.\.\.\(running && turn\.runId \? \{ stop: async \(\) => \{/);
    assert.match(route, /const result = await stopAgentRun\(identity, now\.runId, agentDeps\);/);
    assert.match(route, /\$\{running \? `\\n\$\{runningWorkState\(true, workPlace\(waiting\)\)\}` : ""\}/);
    assert.match(talk, /event\.type === "stopped"\) update\(/);
    assert.match(talk, /outcome: \{ status: "stopped" as const, line: event\.line \}/);
  });

  /* ───────── b) 사진 · 파일 ───────── */
  await rule("b) 첨부 규칙 — 20개 · 형식 · 하나 5MB · 모두 6MB · 모양이 틀리면 통째로 거절", () => {
    const image = { kind: "image", name: "a.png", mediaType: "image/png", data: PNG };
    assert.deepEqual(parseTalkAttachments(undefined), { ok: true, items: [] });
    const ok = parseTalkAttachments([image, { name: "목록.md", mediaType: "", data: b64("# 서류") }]);
    assert.ok(ok.ok && ok.items.length === 2 && ok.items[1].kind === "file" && ok.items[1].mediaType === "text/markdown", "형식이 비어도 이름 끝으로");
    assert.equal(TALK_ATTACH.count, 20);
    assert.deepEqual(parseTalkAttachments(Array.from({ length: 21 }, () => image)), { ok: false, why: "count" });
    assert.deepEqual(parseTalkAttachments([{ name: "a.exe", mediaType: "application/x-msdownload", data: b64("x") }]), { ok: false, why: "type" });
    assert.deepEqual(parseTalkAttachments([{ name: "v.mp4", mediaType: "video/mp4", data: b64("x") }]), { ok: false, why: "type" }, "서버는 동영상 파일을 받지 않는다 — 기기가 장면 사진으로 바꿔 보낸다(talk-extras-2)");
    assert.deepEqual(parseTalkAttachments([{ ...image, kind: "file" }]), { ok: false, why: "type" }, "종류와 형식이 맞아야");
    const big = "A".repeat(Math.ceil((TALK_ATTACH.fileBytes + 10) * 4 / 3 / 4) * 4);
    assert.deepEqual(parseTalkAttachments([{ name: "big.pdf", mediaType: "application/pdf", data: big }]), { ok: false, why: "size" });
    const half = "A".repeat(Math.floor(TALK_ATTACH.fileBytes * 0.7 * 4 / 3 / 4) * 4);
    assert.deepEqual(parseTalkAttachments([1, 2].map((n) => ({ name: `${n}.pdf`, mediaType: "application/pdf", data: half }))), { ok: false, why: "total" });
    assert.deepEqual(parseTalkAttachments([{ ...image, data: "not base64!" }]), { ok: false, why: "shape" });
    assert.deepEqual(parseTalkAttachments("x"), { ok: false, why: "shape" });
    assert.ok(TALK_BODY_BYTES > TALK_ATTACH.totalBytes * 4 / 3, "몸통 상한이 첨부 6MB(base64) 를 담는다");
    assert.match(read("app/api/talk/route.ts"), /readBoundedJson\(request, TALK_BODY_BYTES\)/);
  });

  await rule("b) 요청 — 첨부만 보내도 된다 · 운영자만(손님은 TALK_EXTRAS_OPEN=1 일 때만) · 까닭 있는 거절", async () => {
    const body = { message: "", history: [], attachments: [{ name: "a.png", mediaType: "image/png", data: PNG }] };
    assert.equal(parseTalkRequest(body)?.attachments?.length, 1);
    assert.equal(parseTalkRequest({ message: "", history: [] }), null, "글도 첨부도 없으면 받지 않는다");
    assert.equal((await admitTalkTurn(identity, body, admission(true))).ok, true, "운영자");
    // 모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)
    assert.equal((await admitTalkTurn(identity, body, admission(false))).ok, true, "기본(모두에게 열기)에서는 손님도 첨부");
    const closed = await admitTalkTurn(identity, body, admission(false, { OPEN_ALL_TO_SIGNED_IN: "0" }));
    assert.ok(!closed.ok && closed.status === 403 && closed.code === "TALK_ATTACH_CLOSED", "손님은 스위치가 꺼져 있으면 첨부를 받지 않는다");
    assert.equal((await admitTalkTurn(identity, { message: "안녕", history: [] }, admission(false))).ok, true, "글만은 손님도(대화가 열려 있으면)");
    assert.equal((await admitTalkTurn(identity, body, admission(false, { TALK_EXTRAS_OPEN: "1" }))).ok, true, "스위치를 켜면 손님도");
    const bad = await admitTalkTurn(identity, { ...body, attachments: Array.from({ length: 21 }, () => body.attachments[0]) }, admission(true));
    assert.ok(!bad.ok && bad.code === "TALK_BAD_ATTACHMENT" && bad.message === ATTACH_REFUSED.count);
    assert.equal(talkExtrasOn(true, {}), true); assert.equal(talkExtrasOn(false, {}), false); assert.equal(talkExtrasOn(false, { TALK_EXTRAS_OPEN: "1" }), true);
  });

  await rule("b) AI 에게 — 그림 · 문서 · 글 블록이 사업 상태 · 손님 말 앞에 · 읽지 못한 파일은 그렇다고 · 그 차례에만", async () => {
    const parsed = parseTalkAttachments([{ name: "a.png", mediaType: "image/png", data: PNG }, { name: "b.pdf", mediaType: "application/pdf", data: b64("%PDF-1.4") }, { name: "c.txt", mediaType: "text/plain", data: b64("부가세 신고 자료") }, { name: "d.docx", mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data: b64("not a zip") }]);
    assert.ok(parsed.ok);
    const blocks = await attachmentBlocks(parsed.items);
    assert.deepEqual(blocks.map((block) => block.type), ["image", "document", "text", "text"]);
    assert.deepEqual((blocks[0] as unknown as { source: unknown }).source, { type: "base64", media_type: "image/png", data: PNG });
    assert.match(String(blocks[2].text), /^\[첨부 파일: c\.txt\]\n부가세 신고 자료$/);
    assert.match(String(blocks[3].text), /읽지 못했어요/);
    const messages = talkMessages({ message: "이거 봐 줘", history: [{ role: "user", text: "앞 말" }, { role: "assistant", text: "네" }], state: "[지금 사업 상태]", attachments: blocks });
    const last = messages.at(-1)!.content as { type: string; text?: string }[];
    assert.deepEqual(last.map((block) => block.type), ["image", "document", "text", "text", "text", "text"]);
    assert.equal(last.at(-2)?.text, "[지금 사업 상태]"); assert.equal(last.at(-1)?.text, "이거 봐 줘");
    assert.ok(messages.slice(0, -1).every((message) => typeof message.content === "string"), "지난 말에는 첨부가 없다");
    const only = talkMessages({ message: "", history: [], state: "[지금 사업 상태]", attachments: blocks.slice(0, 1) }).at(-1)!.content as { type: string }[];
    assert.deepEqual(only.map((block) => block.type), ["image", "text"], "첨부만 보낸 말 — 빈 손님 말 블록이 없다");
    assert.match(read("app/api/talk/route.ts"), /const attachments = !report && turn\.attachments\?\.length \? await attachmentBlocks\(turn\.attachments\) : undefined;/);
  });

  await rule("b) 기록 — 이름 · 종류 · 크기만(손님 말) · 지난 대화에는 (첨부: …) 한 줄 · 서버 기록과 합쳐도 남는다 · 서류 준비도 같은 첨부를 읽는다", () => {
    const parsed = parseTalkAttachments([{ name: "a.png", mediaType: "image/png", data: PNG }, { name: "세금.pdf", mediaType: "application/pdf", data: b64("%PDF") }]);
    assert.ok(parsed.ok);
    const files = fileMetaOf(parsed.items);
    assert.deepEqual(files.map((file) => [file.kind, file.name]), [["image", "a.png"], ["file", "세금.pdf"]]);
    const saved = cleanTalkMessages([{ id: "m1", role: "user", text: "", at: 1, files }, { id: "m2", role: "assistant", text: "네", at: 2, files }]);
    assert.equal(saved.length, 2, "글 없이 첨부만 보낸 말도 남는다");
    assert.deepEqual(saved[0].files, files); assert.equal(saved[1].files, undefined, "AI 말에는 없다");
    assert.ok(!JSON.stringify(saved).includes(PNG), "첨부 자체는 남기지 않는다");
    assert.equal(filesLine(files), "(첨부: 사진 1장, 세금.pdf)");
    assert.equal(talkHistory(saved)[0].text, "(첨부: 사진 1장, 세금.pdf)");
    const server: TalkMessage[] = [{ id: "m1", role: "user", text: "(첨부: 사진 1장, 세금.pdf)", at: 1 }];
    assert.deepEqual(mergeTalk(server, saved).merged[0].files, files, "서버가 기준이어도 이 기기의 첨부 이름은 남는다");
    const uploads = attachmentUploads(parsed.items);
    assert.deepEqual(uploads.map((upload) => upload.kind), ["image", "file"]);
    assert.match(read("app/api/talk/route.ts"), /files: attachmentUploads\(turn\.attachments \?\? \[\]\)/);
    assert.match(read("lib/talk/tools.ts"), /the founder pastes or attaches \(a screenshot, photo or file\)/);
  });

  await rule("b) 첨부 상자 — 실측 3-11 줄 순서(사진 · 동영상 / 카메라 / 파일 / 연결된 앱) · 형식 제한 · 운영자만(스위치)", () => {
    const menu = read("app/plan/talk/TalkAttachMenu.tsx");
    const rows = [...menu.matchAll(/data-talk-attach-row="(\w+)">.*?<\/span>([^<]+)<\/(?:button|Link)>/g)].map((hit) => hit[2]);
    assert.deepEqual(rows, M.attach.rows, "줄 글 · 순서");
    assert.match(menu, /accept=\{`\$\{TALK_IMAGE_ACCEPT\},\$\{TALK_VIDEO_ACCEPT\}`\} multiple/); assert.match(menu, /capture="environment"/); assert.match(menu, /accept=\{TALK_FILE_ACCEPT\} multiple/);
    assert.match(menu, /const open = ATTACH_READY && pickable;/);
    assert.match(read("app/plan/talk/Talk.tsx"), /<TalkAttachMenu planId=\{planId\} pickable=\{extras\}/);
    assert.match(read("app/plan/talk/page.tsx"), /<Talk extras=\{talkExtrasOn\(gate\.sees\)\}[^>]*\/>/);
  });

  /* ───────── c) 길게 누르기 ───────── */
  await rule("c) 반응 줄 — 실측 순서 7개 + 더보기 · 알약 46 · 칸 29 · 사이 9 · 더보기 원 30 #F2F2F2 · 말풍선 위 7", () => {
    assert.deepEqual([...TALK_REACTIONS], M.react.emojis);
    const css = read("app/plan/talk/talk.module.css");
    const rule_ = (selector: string) => { const hit = css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`)); assert.ok(hit, `${selector} 규칙`); return hit![2]; };
    const pill = rule_(".react"), cell = rule_(".react button"), more = rule_(".react .reactMore");
    assert.match(pill, new RegExp(`height: ${M.react.height}px;`)); assert.match(pill, new RegExp(`gap: ${M.react.gap}px;`)); assert.match(pill, new RegExp(`padding: 0 ${M.react.padRight}px 0 ${M.react.padLeft}px;`));
    assert.match(pill, /background: #ffffff;/); assert.match(pill, /border-radius: var\(--ui-r\);/);
    assert.match(cell, new RegExp(`width: ${M.react.cell}px; height: ${M.react.cell}px;`)); assert.match(cell, new RegExp(`font-size: ${M.react.emoji}px;`));
    assert.match(more, new RegExp(`width: ${M.react.more}px; height: ${M.react.more}px;`)); assert.match(more, new RegExp(`background: ${M.react.moreBackground.toLowerCase()};`));
    const press = read("app/plan/talk/TalkPress.tsx");
    assert.match(press, new RegExp(`const REACT_HEIGHT = ${M.react.height}, REACT_GAP = ${M.react.aboveBubble};`));
    assert.match(press, /TALK_REACTIONS\.map\(\(emoji\) => <button key=\{emoji\}/); assert.match(press, /aria-label="이모지 더 보기"/);
  });

  await rule("c) 메뉴 줄 — AI: 답장 · 복사 · 선택 / 손님: + 되돌리기(빨강) · 보내기 실패한 말은 되돌리기 없음 · 손님 말이면 뒤에 대화가 없어도 되돌리기", () => {
    const press = read("app/plan/talk/TalkPress.tsx"), talk = read("app/plan/talk/Talk.tsx");
    const label: Record<string, string> = { reply: "답장", copy: "복사", select: "선택", rewind: "되돌리기" };
    const keys = [...press.matchAll(/data-talk-menu-item="(\w+)"><\w+ aria-hidden="true" \/>([^<]*)</g)];
    assert.ok(keys.every(([, key, text]) => text.includes(label[key])), "줄마다 그 글");
    assert.deepEqual(keys.map(([, key]) => label[key]), M.press.rows.user, "줄 순서(되돌리기는 손님 말에만)");
    assert.deepEqual(M.press.rows.assistant, M.press.rows.user.filter((row: string) => row !== "되돌리기"));
    assert.match(press, /\{target\.rewind && <button[^>]*className=\{styles\.menuDanger\}/, "되돌리기는 rewind 가 있을 때만(손님 말)");
    assert.match(talk, /rewind: message\.sendError \? undefined : rewindAsk\(message\.id\)/, "보내기 실패한 말은 되돌리기 없음");
    assert.match(talk, /rewindTo\(messages, id\)\?\.confirm \?\? REWIND_BODY/, "뒤에 대화가 없어도 같은 확인창");
    assert.ok(!/press\(\{ id: message\.id, text, role: "assistant"[^}]*rewind/.test(talk), "AI 말에는 되돌리기 없음");
    assert.equal(REWIND_BODY, "이 말 뒤의 대화가 지워져요.");
  });

  await rule("c) 반응은 말풍선 단위로 손님 반응 하나(바꾸면 바뀐다) · 모양이 틀린 것은 저장하지 않는다 · 서버 기록과 합쳐도 남는다", () => {
    const base: TalkMessage = { id: "a1", role: "assistant", text: "첫 말풍선\n\n둘째 말풍선", at: 1 };
    const one = react(base, 1, "👍", 10), two = react(one, 1, "🔥", 11), other = react(two, 0, "❤️", 12);
    assert.deepEqual(two.reactions, [{ emoji: "🔥", part: 1, actor: "user", at: 11 }]);
    assert.equal(other.reactions?.length, 2);
    assert.equal(react(base, 0, "<script>", 1), base, "이모지가 아니면 그대로");
    assert.deepEqual(cleanReactions([{ emoji: "👍", part: 0, actor: "user", at: 1 }, { emoji: "x", part: 0, actor: "user", at: 1 }, { emoji: "👍", part: -1, actor: "user", at: 1 }]), [{ emoji: "👍", part: 0, actor: "user", at: 1 }]);
    assert.deepEqual(cleanTalkMessages([other])[0].reactions, other.reactions, "이 기기 기록에 남는다");
    assert.deepEqual(mergeTalk([{ ...base }], [other]).merged[0].reactions, other.reactions, "서버 기록과 합쳐도");
    assert.match(read("app/plan/talk/Talk.tsx"), /press\(\{ id: message\.id, text, role: "assistant", part: n \}\)/, "AI 말풍선마다 몇 번째인지");
  });

  /* ───────── d) 링크 미리보기 ───────── */
  await rule("d) 말 안 첫 https 주소 — 끝 문장부호 · 붙은 한글은 떼고, http 는 아니다", () => {
    assert.equal(firstLink("여기 https://www.bok.or.kr/portal/main.do 보세요."), "https://www.bok.or.kr/portal/main.do");
    assert.equal(firstLink("(https://example.com/a?b=1)"), "https://example.com/a?b=1");
    assert.equal(firstLink("https://example.com에서 확인했어요"), "https://example.com");
    assert.equal(firstLink("http://example.com 은 안 돼요"), null);
    assert.equal(firstLink("주소 없음"), null);
  });

  const resolver = (table: Record<string, string[]>): ResolveHost => async (host) => table[host] ?? [];
  await rule("d) 서버가 열기 전 — 사설 · 내부 · 메타데이터 · localhost · 우리 주소 · 포트 · 아이디@ · http 는 막고, 이름이 사설 주소로 풀려도 막는다", async () => {
    const dns = resolver({ "good.example": ["93.184.215.14"], "inside.example": ["10.0.0.8"], "meta.example": ["169.254.169.254"], "mixed.example": ["93.184.215.14", "fd00::1"], "v6.example": ["::ffff:127.0.0.1"] });
    for (const url of ["http://good.example/", "https://127.0.0.1/", "https://10.1.2.3/", "https://169.254.169.254/latest/meta-data", "https://[::1]/", "https://0x7f000001/", "https://localhost/", "https://printer.local/", "https://intranet/", "https://user:pw@good.example/", "https://good.example:8443/", "https://oneulstart.com/", "https://admin.oneulstart.com/", "https://inside.example/", "https://meta.example/", "https://mixed.example/", "https://v6.example/", "https://unknown.example/"]) {
      assert.equal((await guardLink(url, dns)).ok, false, `막아야: ${url}`);
    }
    assert.equal((await guardLink("https://good.example/page", dns)).ok, true);
  });

  await rule("d) 리다이렉트는 따라가지 않고 다음 주소를 다시 본다 · 3번까지 · HTML 만 · 256KB · og 제목 · 그림 주소도 주소 규칙을 지난다", async () => {
    const dns = resolver({ "good.example": ["93.184.215.14"], "inside.example": ["10.0.0.8"] });
    const seen: { url: string; init?: RequestInit }[] = [];
    const site = (routes: Record<string, () => Response>): typeof fetch => (async (input: RequestInfo | URL, init?: RequestInit) => { const url = String(input); seen.push({ url, init }); return (routes[url] ?? (() => new Response("", { status: 404 })))(); }) as typeof fetch;
    const html = (body: string) => () => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
    const moved = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
    const ok = await fetchLinkPreview("https://good.example/a", { resolve: dns, fetch: site({ "https://good.example/a": moved("/b"), "https://good.example/b": html(`<title>예전 제목</title><meta property="og:title" content="한국은행 기준금리 &amp; 소식"><meta property="og:image" content="/og.png">`) }) });
    assert.deepEqual(ok, { url: "https://good.example/b", title: "한국은행 기준금리 & 소식", host: "good.example", image: "https://good.example/og.png" });
    assert.ok(seen.every((call) => call.init?.redirect === "manual" && call.init?.credentials === "omit"), "리다이렉트 · 쿠키는 직접 다룬다");
    seen.length = 0;
    assert.equal(await fetchLinkPreview("https://good.example/a", { resolve: dns, fetch: site({ "https://good.example/a": moved("https://inside.example/admin") }) }), null, "내부로 넘겨주면 열지 않는다");
    assert.ok(!seen.some((call) => call.url.includes("inside.example")), "내부 주소에는 요청이 가지 않는다");
    assert.equal(await fetchLinkPreview("https://good.example/a", { resolve: dns, fetch: site({ "https://good.example/a": moved("http://169.254.169.254/") }) }), null);
    const loop = site(Object.fromEntries([0, 1, 2, 3, 4].map((n) => [`https://good.example/${n}`, moved(`/${n + 1}`)])));
    assert.equal(await fetchLinkPreview("https://good.example/0", { resolve: dns, fetch: loop }), null, "넘겨주기 3번 넘으면 그만");
    assert.equal(await fetchLinkPreview("https://good.example/j", { resolve: dns, fetch: site({ "https://good.example/j": () => new Response("{}", { headers: { "content-type": "application/json" } }) }) }), null, "HTML 만");
    assert.equal(await fetchLinkPreview("https://inside.example/", { resolve: dns, fetch: site({}) }), null);
    assert.deepEqual(readPreview(`<meta content="사설 그림" property="og:title"><meta property="og:image" content="https://10.0.0.1/x.png">`, "https://good.example/"), { title: "사설 그림" }, "그림 주소도 주소 규칙");
    assert.equal(readPreview("<html><body>제목 없음</body></html>", "https://good.example/"), null, "제목이 없으면 카드 없음");
    const huge = `<title>앞</title>${"x".repeat(400_000)}`;
    assert.equal((await fetchLinkPreview("https://good.example/h", { resolve: dns, fetch: site({ "https://good.example/h": html(huge) }) }))?.title, "앞", "앞 256KB 만 읽는다");
  });

  await rule("d) /api/talk/link-preview — 자율 채팅 문 · 새 기능 스위치 · 1분 30번 · 다른 사이트 요청 막기 · AI 를 부르지 않는 길로 표에 적힘", () => {
    const route = read("app/api/talk/link-preview/route.ts");
    assert.match(route, /talkGate\(await agentIdentity\(\), \{ isOperator: agentDeps\.isOperator \}\)/);
    assert.match(route, /if \(!talkExtrasOn\(gate\.sees\)\)/);
    assert.match(route, /enforceRateLimit\("talk-link-preview", request, \{ limit: 30, windowMs: 60_000/);
    assert.match(route, /request\.headers\.get\("sec-fetch-site"\) === "cross-site"/, "다른 사이트에서 온 요청은 막는다");
    assert.match(route, /fetchLinkPreview\(url, \{ fetch, resolve: dohResolve\(\) \}\)/);
    assert.ok(AI_CONSENT_EXEMPT.some((item) => item.path === "/api/talk/link-preview" && /AI 를 부르지 않는다/.test(item.why)));
  });

  await rule("d) 카드 — 실측 3-6 · 12-6 값(그림 없음 288×66 r21 · 지구 #AAAAAA 20 · 제목 16 #000 · 도메인 13 #7A7A7A / 그림 있음 r22 · 안쪽 4 · 그림 158 r18) · 말풍선과 사이 6 · 주소가 든 말풍선 다음", () => {
    const css = read("app/plan/talk/talk.module.css"), L = M.link;
    const rule_ = (selector: string) => { const hit = css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`)); assert.ok(hit, `${selector} 규칙`); return hit![2]; };
    const card = rule_(".link"), picture = rule_(".link img"), row = rule_(".linkRow"), imageRow = rule_(".link[data-image] .linkRow"), icon = rule_(".linkRow svg"), title = rule_(".linkText strong"), domain = rule_(".linkText small");
    assert.match(card, new RegExp(`width: ${L.width}px;`)); assert.match(card, /border-radius: var\(--ui-r\);/); assert.match(card, new RegExp(`background: var\\(--tl-card, ${L.background.toLowerCase()}\\);`), "바탕 = 토스식 표 --tl-card(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게 · 실측 값은 표가 없을 때)");
    assert.match(rule_(".link[data-image]"), new RegExp(`padding: ${L.imageInset}px ${L.imageInset}px 0; border-radius: var\\(--ui-r\\);`));
    assert.match(picture, new RegExp(`height: ${L.picture}px; border-radius: var\\(--ui-r\\);`));
    assert.match(row, new RegExp(`gap: ${L.textLeft - L.iconLeft - L.icon}px; height: ${L.height}px; padding: 0 ${mv("doc10/12-24/textRight.gap")}px 0 ${L.iconLeft}px;`), "글 오른쪽 여백 = 실측 12-24");
    assert.match(imageRow, new RegExp(`height: ${L.imageHeight - L.imageInset - L.picture}px; padding: 0 ${mv("doc10/12-24/textRight.gap")}px 0 ${L.iconLeft - L.imageInset}px;`));
    assert.match(icon, new RegExp(`width: ${L.icon}px; height: ${L.icon}px; color: ${L.iconColor.toLowerCase()};`));
    const rem = (value: number) => `${String(+(value / 16).toFixed(4)).replace(/^0\./, "\\.")}rem`; // 글자는 rem(큰 글씨 따라감, 2026-12-07 A-61)
    assert.match(title, new RegExp(`color: ${L.titleColor.toLowerCase()}; font-size: ${rem(L.title)};`)); assert.match(domain, new RegExp(`color: ${L.domainColor.toLowerCase()}; font-size: ${rem(L.domain)};`));
    assert.match(css, new RegExp(`\\.turn > a\\.link \\{ margin-top: ${L.gap - M.bubble.sameGap}px; \\}`), "같은 쪽 간격 2 + 4 = 6");
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /\{linkAfter\(message\.text, message\)\}/, "손님 말풍선 다음");
    assert.match(talk, /<p key=\{n\} className=\{`\$\{styles\.ai\}[^\n]*<\/p>, linkAfter\(text, message\), \.\.\.\(split\.at\.get\(n\) \?\? \[\]\)\.filter\(\(card\) => !movedOut\.has\(card\.id\)\)\.map\(cardView\)\]/, "AI 는 주소가 든 그 말풍선 다음(2026-12-09 점검 5차 F: 그 뒤에 그 말풍선 자리의 가격 비교 카드)");
    assert.match(talk, /if \(!extras \|\| streaming === message\.id\) return null;/, "운영자 · 스위치 · 다 나온 뒤에만");
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ntalk-extras: all rules passed");
});
