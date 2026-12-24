import assert from "node:assert/strict";
import { lightCss } from "./lib/light-css";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { fakeArtifactAuthor, type ArtifactAuthor } from "../lib/artifacts/author";
import { artifactsEnabled, ARTIFACT_LIMITS, TALK_ARTIFACTS_ENABLED_ENV } from "../lib/artifacts/config";
import { cleanDocSpec, docSpecMarkdown } from "../lib/artifacts/document";
import { renderDocFile } from "../lib/artifacts/document-render";
import { artifactsOpen } from "../lib/artifacts/server";
import { claudeSvgEngine, cleanSvg, CLAUDE_SVG_ENGINE, fakeImageEngine, imageEngineFrom } from "../lib/artifacts/image";
import { ARTIFACT_MEASURED } from "../lib/artifacts/measured";
import { applyBridgeOp, BRIDGE_MARK, cleanBridgeOps, cleanMiniappHtml, miniappSrcdoc, miniappWrapper, MINIAPP_CSP, MINIAPP_RELAY, MINIAPP_SANDBOX, readBridgeMessage, scriptJson } from "../lib/artifacts/miniapp";
import { artifactIcon, makeImage, makeMiniapp, type ArtifactDeps } from "../lib/artifacts/service";
import { ARTIFACT_SHEET_ROWS, artifactFileItems } from "../lib/artifacts/sheet";
import { isArtifactId, MemoryArtifactStore } from "../lib/artifacts/store";
import { ARTIFACT_TOOLS } from "../lib/artifacts/talk";
import type { DocSpec } from "../lib/artifacts/types";
import type { TalkEvent } from "../lib/talk/protocol";
import { readyTools, TALK_TOOLS, type TalkTool, type TalkToolContext } from "../lib/talk/tools";

/*
 * 보관함 만들기 3종(문서 · 이미지 · 미니앱 — 참고 앱 실측 2-6 · 12-1-f · 앱 코드 명세 05 §6)의 규칙. 크롬 없이 PR 마다. 실제 화면 쪽은 scripts/ui-rules.mjs ⑬ · ⑯.
 *   보안   미니앱은 두 겹 sandbox(allow-scripts allow-forms — allow-same-origin 없음) · srcdoc · 정책에 바깥 주소 · 'self' · * 가 없다 · 저장 칸 다리는 자기 틀이 보낸 것만
 *   판     고치면 같은 번호의 새 판(옛 판은 남는다) · 남의 번호는 없는 것과 같다 · 판 상한 · 계정 상한
 *   문     스위치(TALK_ARTIFACTS_ENABLED) 기본 꺼짐 + 운영자만 — 도구는 context.artifacts 가 있을 때만 AI 에게 간다
 *   파일   문서는 서버가 그린다(PPT · 워드 · 엑셀 = zip, PDF = %PDF) · 그림은 엔진 연결부(가짜만 — 실제 엔진은 결제 · 열쇠 뒤)
 *   자리   새 API 길은 동의 표 예외(AI 를 안 부른다) · 마이그레이션 파일만(표 이름 · 준비 점검 · 탈퇴 삭제)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 6).join(" ") : String(error)}`); }
}
const read = (path: string) => lightCss(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const OWNER = "owner-a", OTHER = "owner-b";
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function deps(over: Partial<ArtifactDeps> = {}): ArtifactDeps {
  return { store: new MemoryArtifactStore(() => new Date("2026-12-04T03:00:00Z"), newId), author: fakeArtifactAuthor, image: fakeImageEngine, business: async () => "업종: 카페", ...over };
}
function context(artifacts?: ArtifactDeps) {
  const events: TalkEvent[] = [];
  const ctx: TalkToolContext = { ownerHash: OWNER, planId: null, said: [], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date(), emit: (event) => events.push(event), turn: { say: [], question: "", cards: 0 }, ...(artifacts ? { artifacts } : {}) };
  return { ctx, events };
}
const tool = (name: string) => { const found = ARTIFACT_TOOLS.find((item) => item.name === name); assert.ok(found?.run, name); return found as TalkTool & { run: NonNullable<TalkTool["run"]> }; };

(async () => {
  await rule("미니앱 틀: sandbox 는 참고 앱 그대로 'allow-scripts allow-forms' — allow-same-origin · 맨 위 이동 · 새 창 · 내려받기 없음", () => {
    assert.equal(MINIAPP_SANDBOX, "allow-scripts allow-forms");
    assert.ok(!/same-origin|top-navigation|popups|downloads|modals|pointer-lock|presentation/.test(MINIAPP_SANDBOX));
    const frame = read("components/miniapp-frame.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(frame, /sandbox=\{MINIAPP_SANDBOX\}/, "우리 화면의 틀도 같은 값");
    assert.match(frame, /srcDoc=\{srcdoc\}/, "주소(src)가 아니라 srcdoc");
    assert.ok(!/\bsrc=\{/.test(frame) && !/allow-same-origin/.test(frame));
    assert.ok(!/postMessage\(/.test(frame), "우리 화면 → 틀로는 아무것도 보내지 않는다");
  });

  await rule("미니앱 정책: 바깥 주소 · 'self' · * · http 가 없다 · 요청 · 틀 · 일꾼 · 양식 · base 막힘", () => {
    const parts = MINIAPP_CSP.split(";").map((part) => part.trim());
    for (const need of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "child-src 'none'", "worker-src 'none'", "object-src 'none'", "form-action 'none'", "base-uri 'none'"]) assert.ok(parts.includes(need), need);
    assert.ok(!/'self'|\*|https?:|wss?:|\.com|\.kr/.test(MINIAPP_CSP), MINIAPP_CSP);
    assert.ok(!/'unsafe-eval'/.test(MINIAPP_CSP), "eval 은 허락하지 않는다");
  });

  await rule("앱 문서: 맨 앞이 정책 <meta> · 그다음 다리 · AI 가 넣은 meta http-equiv · base · link · iframe 은 빠진다 · 처음 값은 깨지지 않는 JSON", () => {
    const evil = `<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/a.css"></head><body><iframe src="https://evil.example"></iframe><p>앱</p></body></html>`;
    const cleaned = cleanMiniappHtml(evil);
    assert.ok(cleaned.ok);
    const doc = miniappSrcdoc(cleaned.html, { memo: "</script><script>alert(1)</script> " });
    assert.ok(doc.startsWith(`<!doctype html><html lang="ko"><head><meta http-equiv="Content-Security-Policy" content="${MINIAPP_CSP}">`), "정책이 맨 앞");
    assert.equal(doc.match(/http-equiv/gi)?.length, 1, "AI 의 정책 meta 는 빠졌다");
    assert.ok(!/<base|<link|<iframe|evil\.example/.test(doc));
    assert.ok(!doc.includes("</script><script>alert"), "처음 값의 닫는 태그가 스크립트를 끊지 못한다");
    assert.ok(doc.indexOf("<script>") < doc.indexOf("<p>앱</p>"), "다리가 앱보다 먼저");
    assert.equal(JSON.parse(scriptJson({ a: "<&> " })).a, "<&> ");
    assert.equal(cleanMiniappHtml("").ok, false);
    assert.equal(cleanMiniappHtml("x".repeat(ARTIFACT_LIMITS.html + 1)).ok, false);
    assert.ok(cleanMiniappHtml("```html\n<div>매출 장부 앱이에요</div>\n```").ok, "``` 울타리는 벗긴다");
  });

  await rule("감싸는 틀: 정책 <meta>(frame-src 'none') 다음 앱 틀 하나(같은 sandbox · srcdoc 속성 안전) · 자기 앱 틀이 보낸 표시 있는 메시지만 넘긴다", () => {
    const wrapper = miniappWrapper(miniappSrcdoc(`<p a="1">"따옴표" & </p>`));
    assert.ok(wrapper.startsWith(`<!doctype html><html lang="ko"><head><meta http-equiv="Content-Security-Policy" content="${MINIAPP_CSP}">`));
    assert.equal(wrapper.match(/<iframe /g)?.length, 1);
    assert.match(wrapper, new RegExp(`<iframe id="app" title="미니앱" sandbox="${MINIAPP_SANDBOX}" srcdoc="`));
    const inside = /srcdoc="([^"]*)"/.exec(wrapper)?.[1] ?? "";
    assert.ok(!/[<>"]/.test(inside), "srcdoc 속성 안에는 < > \" 가 그대로 없다");
    assert.match(MINIAPP_RELAY, /e\.source!==f\.contentWindow/, "자기 앱 틀이 보낸 것만");
    assert.match(MINIAPP_RELAY, new RegExp(`\\[${JSON.stringify(BRIDGE_MARK).replace(/"/g, '\\"')}\\]!==1`), "표시 없는 것은 버린다");
  });

  await rule("저장 칸 다리: 보낸 창이 그 틀 · 출처 'null' · 표시 · 모양 · 길이가 맞을 때만 받는다 · 상한을 넘는 쓰기는 버린다", () => {
    const frame = {}, ok = { source: frame, origin: "null", data: { [BRIDGE_MARK]: 1, op: "set", key: "k", value: "v", opId: "1" } };
    assert.deepEqual(readBridgeMessage(ok, frame), { op: "set", key: "k", value: "v", opId: "1" });
    assert.equal(readBridgeMessage({ ...ok, source: {} }, frame), null, "다른 창");
    assert.equal(readBridgeMessage({ ...ok, origin: "https://oneulstart.com" }, frame), null, "출처가 null 이 아님");
    assert.equal(readBridgeMessage({ ...ok, data: { ...ok.data, [BRIDGE_MARK]: 2 } }, frame), null);
    assert.equal(readBridgeMessage({ ...ok, data: { ...ok.data, key: "k".repeat(ARTIFACT_LIMITS.stateKey + 1) } }, frame), null);
    assert.equal(readBridgeMessage({ ...ok, data: { ...ok.data, value: 3 } }, frame), null);
    assert.equal(readBridgeMessage(ok, null), null, "틀이 없으면 아무것도");
    let state: Record<string, string> = {};
    for (let index = 0; index < ARTIFACT_LIMITS.stateKeys; index++) state = applyBridgeOp(state, { op: "set", key: `k${index}`, value: "v", opId: String(index) })!;
    assert.equal(applyBridgeOp(state, { op: "set", key: "one-more", value: "v", opId: "x" }), null, "칸 수 상한");
    assert.equal(applyBridgeOp({}, { op: "set", key: "k", value: "v".repeat(ARTIFACT_LIMITS.stateChars), opId: "x" }), null, "글자 상한");
    assert.deepEqual(applyBridgeOp({ a: "1" }, { op: "clear", opId: "c" }), {});
    assert.deepEqual(cleanBridgeOps([{ op: "set", key: "a", value: "1", opId: "1" }]), [{ op: "set", key: "a", value: "1", opId: "1" }]);
    assert.equal(cleanBridgeOps([{ op: "set", key: "a", value: "1", opId: "1" }, { op: "drop" }]), null, "하나라도 틀리면 묶음 전체를 버린다");
    assert.equal(cleanBridgeOps([]), null);
  });

  await rule("판: 처음 1판 · 고치면 같은 번호의 새 판(옛 판은 남는다) · 남의 번호는 없는 것과 같다 · 판 상한 · 지우기", async () => {
    const d = deps();
    const first = await makeMiniapp(d, { ownerHash: OWNER, planId: null, title: "매출 장부", brief: "날짜와 금액을 적는 장부", icon: "📒" });
    assert.ok(first.ok && first.created && first.version.version === 1 && first.summary.icon === "📒");
    const id = first.summary.id;
    const second = await makeMiniapp(d, { ownerHash: OWNER, planId: null, title: "매출 장부", brief: "합계를 위에 보여 줘", artifactId: id });
    assert.ok(second.ok && !second.created && second.version.version === 2 && second.summary.id === id);
    const found = await d.store.read(OWNER, id);
    assert.deepEqual(found?.versions.map((item) => item.version), [2, 1], "새 판이 위 · 옛 판도 남는다");
    assert.ok((await d.store.version(OWNER, id, 1))?.content.kind === "miniapp");
    const foreign = await makeMiniapp(d, { ownerHash: OTHER, planId: null, title: "남의 것", brief: "고쳐 줘", artifactId: id });
    assert.deepEqual(foreign, { ok: false, code: "not_found" }, "남의 번호로 고치지 못한다");
    assert.equal(await d.store.read(OTHER, id), null);
    assert.equal(await d.store.remove(OTHER, id), false, "남의 것을 지우지 못한다");
    const store = d.store as MemoryArtifactStore;
    for (let index = 0; index < ARTIFACT_LIMITS.versions + 3; index++) await store.addVersion(OWNER, id, { content: { kind: "miniapp", html: "<p>판 하나 더</p>" }, note: "" });
    assert.equal((await store.read(OWNER, id))?.versions.length, ARTIFACT_LIMITS.versions, "판은 상한까지만 남는다");
    assert.equal(await store.addVersion(OWNER, id, { content: { kind: "image", mime: "image/png", prompt: "", engine: "fake", base64: "" }, note: "" }), null, "다른 종류로 고치지 못한다");
    assert.equal(await store.remove(OWNER, id), true);
    assert.equal(await store.read(OWNER, id), null);
    assert.equal(isArtifactId(id), true); assert.equal(isArtifactId("../x"), false);
  });

  await rule("계정 상한 · 저장 칸(번호가 늘고 다시 열어도 남는다 · 미니앱만) · 탈퇴 때 다 지운다", async () => {
    const store = new MemoryArtifactStore(() => new Date(), newId);
    const made = await store.create(OWNER, { kind: "miniapp", title: "예약표", planId: null, format: null, content: { kind: "miniapp", html: "<p>예약표</p>" }, note: "" });
    assert.ok(made !== "full");
    const id = made.summary.id;
    const wrote = await store.writeState(OWNER, id, [{ op: "set", key: "rows", value: "[1]", opId: "a" }, { op: "set", key: "sum", value: "1", opId: "b" }]);
    assert.deepEqual(wrote, { state: { rows: "[1]", sum: "1" }, seq: 2, applied: 2, rejected: 0 });
    assert.deepEqual(await store.readState(OWNER, id), { state: { rows: "[1]", sum: "1" }, seq: 2 }, "다시 열면 처음 값으로 들어간다");
    assert.equal(await store.writeState(OTHER, id, [{ op: "clear", opId: "x" }]), null, "남의 저장 칸은 없는 것과 같다");
    const doc = await store.create(OWNER, { kind: "document", title: "안내", planId: null, format: "pdf", content: { kind: "document", format: "pdf", spec: { title: "안내", sections: [] } }, note: "" });
    assert.ok(doc !== "full");
    assert.equal(await store.writeState(OWNER, doc.summary.id, [{ op: "clear", opId: "x" }]), null, "문서에는 저장 칸이 없다");
    assert.equal(await store.removeAll(OWNER), 2);
    const full = new MemoryArtifactStore(() => new Date(), newId);
    for (let index = 0; index < ARTIFACT_LIMITS.perOwner; index++) await full.create(OWNER, { kind: "image", title: "그림", planId: null, format: null, content: { kind: "image", mime: "image/svg+xml", prompt: "", engine: "fake", base64: "" }, note: "" });
    assert.equal(await full.create(OWNER, { kind: "image", title: "하나 더", planId: null, format: null, content: { kind: "image", mime: "image/svg+xml", prompt: "", engine: "fake", base64: "" }, note: "" }), "full");
  });

  await rule("문: 스위치 기본 꺼짐(1 일 때만) · 운영자만 · 도구는 context.artifacts 가 있을 때만 AI 에게", async () => {
    assert.equal(TALK_ARTIFACTS_ENABLED_ENV, "TALK_ARTIFACTS_ENABLED");
    assert.equal(artifactsEnabled({}), false); assert.equal(artifactsEnabled({ TALK_ARTIFACTS_ENABLED: "true" }), false); assert.equal(artifactsEnabled({ TALK_ARTIFACTS_ENABLED: "1" }), true);
    const server = read("lib/artifacts/server.ts");
    // 2026-12-06 사장님: "관련된 결과물을 다 연결시켜 놓으면 되잖아" — 운영자 문을 풀고 스위치만 본다(로그인은 길마다 따로 확인)
    assert.match(server, /export const artifactsOpen = \(_operator: boolean[^)]*\) => artifactsEnabled\(env\);/, "스위치만 — 로그인한 모든 계정");
    assert.equal(artifactsOpen(false, { TALK_ARTIFACTS_ENABLED: "1" }), true, "운영자가 아니어도 열린다"); assert.equal(artifactsOpen(true, {}), false, "스위치가 꺼져 있으면 운영자도 닫힌다");
    assert.match(read("wrangler.jsonc"), /"TALK_ARTIFACTS_ENABLED": "1"/, "운영에서 켜져 있다");
    assert.match(read("app/api/talk/route.ts"), /artifacts: talkArtifacts\(\{ operator: sees,/);
    assert.match(read("lib/artifacts/api.ts"), /if \(!artifactsOpen\(gate\.sees\)\) return \{ ok: false, response: notFound\(\) \};/, "보관함 길도 같은 문(아니면 404)");
    for (const name of ["make_document", "make_image", "make_miniapp", "list_artifacts"]) assert.ok(TALK_TOOLS.some((item) => item.name === name), `${name} 이 도구 표에`);
    const off = readyTools(TALK_TOOLS, context().ctx).map((item) => item.name), on = readyTools(TALK_TOOLS, context(deps()).ctx).map((item) => item.name);
    for (const name of ["make_document", "make_image", "make_miniapp", "list_artifacts"]) { assert.ok(!off.includes(name), `${name}: 꺼져 있으면 안 준다`); assert.ok(on.includes(name), `${name}: 켜져 있으면 준다`); }
    const preview = read("scripts/preview/env.sh");
    assert.match(preview, /TALK_ARTIFACTS_ENABLED/, "합성 미리보기에서만 켠다");
  });

  await rule("도구: 만들면 카드 하나 · 차례 끝 · 실패면 카드 없음 · 남의 번호 · 그림 엔진 없으면 준비 중 · 목록", async () => {
    const d = deps();
    const { ctx, events } = context(d);
    const out = await tool("make_miniapp").run(ctx, { title: "매출 장부", request: "날짜와 금액을 적는 장부", emoji: "📒" }, "call-1") as { status: string; artifact_id: string; version: number };
    assert.equal(out.status, "made"); assert.equal(out.version, 1);
    const cards = events.filter((event) => event.type === "card");
    assert.equal(cards.length, 1);
    assert.deepEqual((cards[0] as { card: unknown }).card, { kind: "artifact", id: "call-1", artifactId: out.artifact_id, what: "miniapp", title: "매출 장부", line: "미니앱을 만들었어요.", version: 1, icon: "📒", at: (cards[0] as { card: { at: number } }).card.at });
    assert.equal(tool("make_miniapp").ends instanceof Function && (tool("make_miniapp").ends as (r: unknown) => boolean)(out), true, "만들면 차례가 끝난다");
    const edit = await tool("make_miniapp").run(ctx, { title: "매출 장부", request: "합계를 위에", artifact_id: out.artifact_id, emoji: "📒" }, "call-2") as { version: number };
    assert.equal(edit.version, 2);
    assert.equal(ctx.turn?.say.at(-1), "2번째 판으로 고쳤어요.");
    const failing: ArtifactAuthor = { miniapp: async () => null, document: async () => null };
    const bad = context(deps({ author: failing }));
    const failed = await tool("make_miniapp").run(bad.ctx, { title: "앱", request: "만들어 줘", emoji: "📱" }, "c") as { error?: string };
    assert.ok(failed.error && !bad.events.length, "만들지 못하면 카드가 없다");
    const foreign = context(d); foreign.ctx.ownerHash = OTHER;
    assert.match(String((await tool("make_miniapp").run(foreign.ctx, { title: "앱", request: "고쳐", artifact_id: out.artifact_id }, "c") as { error: string }).error), /list_artifacts/);
    const noEngine = context(deps({ image: null }));
    assert.match(String((await tool("make_image").run(noEngine.ctx, { title: "포스터", request: "카페 포스터" }, "c") as { error: string }).error), /준비하고 있어요/);
    const pic = await tool("make_image").run(ctx, { title: "포스터", request: "카페 오픈 포스터", shape: "portrait" }, "c3") as { status: string };
    assert.equal(pic.status, "made");
    const docOut = await tool("make_document").run(ctx, { title: "메뉴판", format: "pdf", request: "아메리카노 4천 원" }, "c4") as { status: string };
    assert.equal(docOut.status, "made");
    assert.match(String((await tool("make_document").run(ctx, { title: "x", format: "hwp", request: "y" }, "c") as { error: string }).error), /pptx, docx, xlsx or pdf/);
    const listed = await tool("list_artifacts").run(ctx, {}, "c") as { items: Array<{ kind: string }> };
    assert.deepEqual(listed.items.map((item) => item.kind).sort(), ["document", "image", "miniapp"]);
    assert.equal(artifactIcon("📒"), "📒"); assert.equal(artifactIcon("가"), null); assert.equal(artifactIcon("📒📒"), null); assert.equal(artifactIcon("🇰🇷"), "🇰🇷");
  });

  await rule("대화 기록: 결과물 카드가 다시 읽어도 남는다(모양이 틀리면 버린다)", async () => {
    const { cleanTalkCard } = await import("../lib/talk/storage");
    const card = { kind: "artifact", id: "c1", artifactId: "00000000-0000-4000-8000-000000000001", what: "miniapp", title: "매출 장부", line: "미니앱을 만들었어요.", version: 2, icon: "📒" };
    assert.deepEqual(cleanTalkCard(card), card);
    assert.equal(cleanTalkCard({ ...card, artifactId: "../x" }), null);
    assert.equal(cleanTalkCard({ ...card, what: "video" }), null);
    assert.deepEqual(cleanTalkCard({ ...card, what: "document", format: "pdf", icon: undefined }), { kind: "artifact", id: "c1", artifactId: card.artifactId, what: "document", title: "매출 장부", line: card.line, version: 2, format: "pdf" });
  });

  await rule("AI 로 가는 부탁 글은 개인 식별 정보 모양을 가린다 · 미니앱 지침에 바깥 요청 금지 · 저장 칸 유지", async () => {
    let seen = "";
    const spy: ArtifactAuthor = { miniapp: async (ask) => { seen = ask.brief; return "<div>장부 앱이에요</div>"; }, document: async () => null };
    await makeMiniapp(deps({ author: spy }), { ownerHash: OWNER, planId: null, title: "고객 명단", brief: "주민번호 900101-1234567 을 적는 앱" });
    assert.ok(!seen.includes("900101-1234567") && seen.includes("[가린 번호]"), seen);
    const author = read("lib/artifacts/author.ts");
    assert.match(author, /no network/i); assert.match(author, /localStorage/);
  });

  await rule("문서 파일: 서버가 그린다 — PPT · 워드 · 엑셀은 zip(제목이 들어 있다) · PDF 는 %PDF · 글꼴 없으면 PDF 는 거절", async () => {
    const raw = { title: "3월 행사 안내", sections: [{ title: "행사", blocks: [{ type: "paragraph", text: "봄맞이 할인" }, { type: "bullets", items: ["아메리카노 3천 원", "라떼 3천5백 원"] }, { type: "table", columns: ["메뉴", "가격"], rows: [["아메리카노", "3000"]] }] }] };
    const cleaned = cleanDocSpec(raw, "안내");
    assert.ok(cleaned.ok);
    const spec: DocSpec = cleaned.spec;
    assert.match(docSpecMarkdown(spec), /## 행사/);
    for (const [format, inside] of [["docx", "word/document.xml"], ["pptx", "ppt/slides/slide1.xml"], ["xlsx", "xl/worksheets/sheet1.xml"]] as const) {
      const file = await renderDocFile(spec, format, { today: "2026-12-04" });
      assert.equal(String.fromCharCode(file.bytes[0], file.bytes[1]), "PK", `${format} 는 zip`);
      assert.ok(file.name.endsWith(`.${format}`));
      const zip = await JSZip.loadAsync(file.bytes);
      const all = (await Promise.all(Object.keys(zip.files).filter((name) => name.endsWith(".xml")).map((name) => zip.file(name)!.async("string")))).join("");
      assert.ok(zip.file(inside), `${format}: ${inside}`);
      assert.ok(all.includes("아메리카노"), `${format}: 내용이 들어 있다`);
    }
    await assert.rejects(renderDocFile(spec, "pdf", { today: "2026-12-04" }), /ARTIFACT_PDF_FONT_REQUIRED/);
    const font = new Uint8Array(readFileSync(new URL("../public/fonts/NanumGothic-Regular.ttf", import.meta.url)));
    const pdf = await renderDocFile(spec, "pdf", { today: "2026-12-04", font: async () => font });
    assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 4)), "%PDF");
    assert.equal(cleanDocSpec({ title: "", sections: "x" }, "").ok, false);
  });

  await rule("그림: 엔진 연결부 — 가짜는 합성 미리보기 · 시험에서만 · 글은 SVG 에 안전하게 · 실제 엔진 열쇠가 없으면 null(준비 중)", async () => {
    assert.equal(imageEngineFrom({}, false), null, "운영 기본값 = 엔진 없음");
    assert.equal(imageEngineFrom({}, true)?.name, "fake");
    assert.equal(imageEngineFrom({ ARTIFACT_IMAGE_ENGINE: "fake" }, false)?.name, "fake");
    const out = await fakeImageEngine.generate({ prompt: `<script>alert(1)</script>`, title: `"</svg><svg onload=1>`, shape: "square" });
    assert.ok(out.ok);
    const svg = new TextDecoder().decode(out.bytes);
    assert.ok(!/<script/.test(svg) && svg.match(/<svg/g)?.length === 1 && svg.includes("&lt;/svg&gt;"), "손님 글은 글자로만 들어간다(태그가 되지 않는다)");
    const made = await makeImage(deps(), { ownerHash: OWNER, planId: null, title: "포스터", brief: "카페", shape: "landscape" });
    assert.ok(made.ok && made.version.content.kind === "image" && made.version.content.mime === "image/svg+xml");
  });

  await rule("그림: 업체 열쇠가 없으면 AI 가 도형 · 글자 그림(SVG)으로 — 스크립트 · 바깥 주소 · 끼워 넣기는 버린다 · 다른 엔진의 SVG 는 여전히 거절", async () => {
    const good = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#f60"/><text x="50" y="55">A</text></svg>`;
    const writer = async () => "설명 한 줄\n```svg\n" + good + "\n```";
    assert.equal(imageEngineFrom({}, false, undefined, writer)?.name, CLAUDE_SVG_ENGINE, "열쇠가 없으면 AI 그림 엔진");
    assert.equal(imageEngineFrom({}, true, undefined, writer)?.name, "fake", "합성 미리보기는 그대로 가짜");
    const clean = cleanSvg(good); assert.ok(clean && clean.includes("xmlns=") && clean.startsWith("<svg"), "깨끗한 그림은 통과(xmlns 를 붙인다)");
    assert.equal(cleanSvg("앞말 " + good + " 뒷말"), clean, "둘레 말은 떼어 낸다");
    const bad = [
      `<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>`, `<svg viewBox="0 0 1 1" onload="alert(1)"></svg>`, `<svg viewBox="0 0 1 1"><rect ONCLICK = "x()"/></svg>`,
      `<svg viewBox="0 0 1 1"><foreignObject><b>x</b></foreignObject></svg>`, `<svg viewBox="0 0 1 1"><image href="https://example.com/a.png"/></svg>`,
      `<svg viewBox="0 0 1 1"><a href="javascript:alert(1)"><rect/></a></svg>`, `<svg viewBox="0 0 1 1"><use href="#a"/></svg>`, `<svg viewBox="0 0 1 1"><style>@import url(https://example.com/a.css)</style></svg>`,
      `<svg viewBox="0 0 1 1"><rect fill="url(https://example.com/a)"/></svg>`, `<svg viewBox="0 0 1 1"><animate attributeName="href" to="x"/></svg>`, `<svg viewBox="0 0 1 1"><iframe src="x"/></svg>`,
      `<!DOCTYPE svg [<!ENTITY a "b">]><svg viewBox="0 0 1 1">&a;</svg>`, `<svg><rect/></svg>`, `<svg viewBox="0 0 1 1"><rect/>`, `<svg viewBox="0 0 1 1"></svg><svg viewBox="0 0 1 1"></svg>`, "", "그릴 수 없어요",
      `<svg viewBox="0 0 1 1">${"<rect/>".repeat(20000)}</svg>`,
    ];
    for (const raw of bad) assert.equal(cleanSvg(raw), null, `버린다: ${raw.slice(0, 60)}`);
    const made = await makeImage(deps({ image: claudeSvgEngine(writer) }), { ownerHash: OWNER, planId: null, title: "로고", brief: "카페 로고", shape: "square" });
    assert.ok(made.ok && made.version.content.kind === "image" && made.version.content.mime === "image/svg+xml", "AI 그림은 보관함에 들어간다");
    for (const raw of [bad[0], bad[1], "그릴 수 없어요"]) { const out = await claudeSvgEngine(async () => raw).generate({ prompt: "x", title: "x", shape: "square" }); assert.equal(out.ok, false, "더러운 답은 실패로(카드 없음)"); }
    assert.equal((await claudeSvgEngine(async () => null).generate({ prompt: "x", title: "x", shape: "square" })).ok, false);
    const service = read("lib/artifacts/service.ts");
    assert.match(service, /deps\.image\.name !== "fake" && deps\.image\.name !== CLAUDE_SVG_ENGINE/, "SVG 를 받는 엔진은 가짜와 AI 그림 둘뿐");
    assert.match(read("app/api/artifacts/[id]/file/route.ts"), /const inline = content\.mime !== "image\/svg\+xml"/, "SVG 는 우리 주소에서 문서로 띄우지 않는다(그대로)");
  });

  await rule("파일 받기 길: SVG · 문서는 늘 내려받기(우리 주소에서 띄우지 않는다) · nosniff · 미니앱 HTML 은 이 길로 나가지 않는다 · 쓰기 길은 다른 사이트 요청을 막는다", async () => {
    const file = read("app/api/artifacts/[id]/file/route.ts"), api = read("lib/artifacts/api.ts"), state = read("app/api/artifacts/[id]/state/route.ts"), one = read("app/api/artifacts/[id]/route.ts");
    assert.match(file, /const inline = content\.mime !== "image\/svg\+xml" && url\.searchParams\.get\("download"\) !== "1";/, "SVG 는 늘 내려받기");
    assert.match(file, /disposition\("attachment", file\.name\)/, "문서는 내려받기");
    // 미리보기에서 잰 사실: middleware.ts 가 응답 정책(CSP)을 덮어쓴다 — 길에서 정책을 거는 것으로 막으려 하지 않는다
    assert.ok(!/Content-Security-Policy/.test(file));
    const svgEngine = { name: "real", generate: async () => ({ ok: true as const, mime: "image/svg+xml" as const, bytes: new TextEncoder().encode("<svg onload=alert(1)>") }) };
    assert.deepEqual(await makeImage(deps({ image: svgEngine }), { ownerHash: OWNER, planId: null, title: "그림", brief: "그려 줘", shape: "square" }), { ok: false, code: "invalid", why: "svg_from_engine" }, "실제 엔진의 SVG 는 받지 않는다");
    assert.match(file, /version\.content\.kind === "miniapp"\) return notFound\(\)/);
    assert.match(api, /"X-Content-Type-Options": "nosniff"/);
    assert.match(state, /crossSiteBlocked\(request\)/); assert.match(one, /export async function DELETE[\s\S]*crossSiteBlocked\(request\)/);
    assert.match(state, /enforceRateLimit\("artifact-state"/);
  });

  await rule("새 API 길 4개는 동의 표 예외(AI 를 부르지 않는다 — 까닭과 함께) · 마이그레이션은 파일만(준비 점검 onlyWhen · 탈퇴 삭제)", () => {
    const routes = read("lib/consent/ai-routes.ts");
    for (const path of ["/api/artifacts", "/api/artifacts/[id]", "/api/artifacts/[id]/file", "/api/artifacts/[id]/state"]) assert.match(routes, new RegExp(`\\{ path: "${path.replace(/[[\]/]/g, "\\$&")}", why: "[^"]*AI 를 부르지 않는다`), path);
    const sql = read("supabase/migrations/20261206150000_talk_artifacts.sql");
    for (const table of ["talk_artifacts", "talk_artifact_versions"]) {
      assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
      assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    }
    assert.match(sql, /revoke all on public\.talk_artifacts, public\.talk_artifact_versions from public, anon, authenticated;/);
    assert.match(sql, /on delete cascade/); assert.match(sql, /unique \(artifact_id, version\)/);
    assert.match(read("lib/schema-readiness.ts"), /\{ file: "20261206150000_talk_artifacts\.sql", [^\n]*tables: \["talk_artifacts", "talk_artifact_versions"\], onlyWhen: \{ env: "TALK_ARTIFACTS_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /await removeArtifactRows\(supabase, ownerHash\);/);
  });

  await rule("만들기 시트: 참고 앱 줄 순서 문서 · 이미지 · 미니앱 → 그다음 우리 세 줄(지우지 않는다) · 결과물 스위치를 켠 운영자에게만 · 대화 초안 주소", async () => {
    assert.deepEqual(ARTIFACT_SHEET_ROWS.map((row) => row.key), [...ARTIFACT_MEASURED.createSheetOrder]);
    assert.deepEqual(ARTIFACT_SHEET_ROWS.map((row) => row.title), ["문서", "이미지", "미니앱"]);
    const { TALK_ASKS } = await import("../lib/talk/asks");
    for (const row of ARTIFACT_SHEET_ROWS) assert.ok(TALK_ASKS[row.key], `${row.key} 초안이 표에`);
    for (const row of ARTIFACT_SHEET_ROWS) assert.ok(row.text.length <= 34, `${row.title}: 설명이 두 줄 안(${row.text.length}자)`);
    const view = read("app/plan/files/Files.tsx");
    assert.ok(view.indexOf("ARTIFACT_SHEET_ROWS.map") < view.indexOf("FILE_KINDS.map"), "참고 앱 줄이 먼저");
    assert.match(view, /\{artifacts && ARTIFACT_SHEET_ROWS\.map/, "스위치를 켠 운영자에게만");
    assert.match(read("app/plan/files/page.tsx"), /<Files artifacts=\{artifactsOpen\(gate\.sees\)\} \/>/);
    const items = artifactFileItems([
      { id: "a", kind: "document", title: "메뉴판", icon: null, planId: null, format: "pdf", version: 2, createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-04T00:00:00Z", deletable: true, chatKey: null, inTab: true },
      { id: "b", kind: "miniapp", title: "장부", icon: "📒", planId: null, format: null, version: 1, createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z", deletable: true, chatKey: null, inTab: true },
    ]);
    assert.deepEqual(items.map((item) => [item.title, item.label, item.href]), [["메뉴판", "PDF 문서 · 2판", "/api/artifacts/a/file"], ["장부", "미니앱", "/plan/miniapp/b"]], "새 것이 위 · 누르면 열기(미니앱은 미니앱 화면 — 실측 12-8, scripts/artifacts-archive.test.ts)");
  });

  await rule("대화 안 미니앱 카드 = 참고 앱 실측 12-1-f(#F4F4F4 · 56 · 알약 28 · 말풍선 최대 폭 · 이모지 24 · 이름 16 · › #7A7A7A 안쪽 20) · 문서 카드(대입: 같은 알약) · 그림 카드(대입: 12-11 캡처 그림) — scripts/artifacts-archive.test.ts", () => {
    const M = ARTIFACT_MEASURED.miniappCard, css = read("app/plan/talk/artifact-card.module.css").replace(/\/\*[\s\S]*?\*\//g, ""), view = read("app/plan/talk/ArtifactCard.tsx");
    const card = /\.card \{([^}]*)\}/.exec(css)?.[1] ?? "";
    assert.match(card, /background: var\(--tl-card, #f4f4f4\)/i, "바탕 = 토스식 표 --tl-card(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게 · 표가 없을 때 실측)"); assert.match(card, new RegExp(`height: ${M.height}px`)); assert.match(card, new RegExp(`border-radius: var\\(--tl-card-radius, ${M.radius}px\\)`));
    assert.match(card, new RegExp(`padding: 0 ${M.padRight}px 0 ${M.padLeft}px`)); assert.match(card, /width: calc\(100% - 30px\)/, "폭 = AI 말풍선 최대(.ai 와 같은 식)");
    assert.match(read("app/plan/talk/talk.module.css"), /\.ai \{[^}]*max-width: calc\(100% - 30px\)/);
    assert.match(css, new RegExp(`\\.icon \\{[^}]*width: ${M.icon}px`)); assert.match(css, new RegExp(`\\.title \\{[^}]*margin-left: ${M.iconGap}px[^}]*font-size: ${M.title}px; font-weight: ${M.titleWeight}`));
    assert.match(css, new RegExp(`\\.chevron \\{[^}]*width: ${M.chevronWidth}px; height: ${M.chevronHeight}px[^}]*stroke: ${M.chevronColor.toLowerCase()}`));
    assert.doesNotMatch(read("app/plan/talk/talk.module.css"), /\.turn > [^{]*\{ margin-top: 8px; \}/, "앞뒤 말풍선과 2(카드 위 8 띄움이 없다 — 말풍선 → 카드 2, 실측 값 맞추기 Y-01)");
    assert.match(view, /if \(card\.what === "miniapp"\) return <Link/);
    // 누르면 미니앱 화면(실측 12-8 — 규칙은 scripts/artifacts-archive.test.ts)
    assert.ok(!/aria-disabled/.test(view));
    assert.match(read("app/plan/talk/TalkCards.tsx"), /if \(card\.kind === "artifact"\) return <ArtifactCard card=\{card\} \/>;/);
  });

  await rule("코드 폴더가 저장소에 올라간다(.gitignore 의 artifacts/ 는 맨 위 결과 폴더용 — 결과물 코드 폴더는 되살린다)", () => {
    const ignore = read(".gitignore").split("\n");
    for (const dir of ["lib/artifacts/", "app/api/artifacts/", "app/dev/artifacts/"]) assert.ok(ignore.indexOf(`!${dir}`) > ignore.indexOf("artifacts/"), dir);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("artifacts: 미니앱 두 겹 sandbox · 정책 · 저장 칸 다리 · 판 · 문(스위치 + 운영자) · 도구 · 문서 파일 · 그림 연결부 · 길 · 마이그레이션 · 만들기 시트 · 미니앱 카드 통과");
})().catch((error) => { console.error(error); process.exit(1); });
