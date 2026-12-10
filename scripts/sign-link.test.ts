import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderDocFile } from "../lib/artifacts/document-render";
import { cleanOutboundCard, outboundHistory, type TalkOutboundCard } from "../lib/integrations/card";
import { findIntegration } from "../lib/integrations/catalog";
import { REQUEST_SIGNATURE_TOOL, SEND_TEXT_TOOL } from "../lib/integrations/tools";
import { readSignTicket, signSignTicket, type SignTicket } from "../lib/integrations/ticket";
import { evaluateMigrations, MIGRATION_CHECKS } from "../lib/schema-readiness";
import { SIGN_LIMITS, signLinkDaily, signLinkEnabled, signLinkPath } from "../lib/sign-link/config";
import { certificateOf } from "../lib/sign-link/copy";
import { cleanStrokes, isSignToken, newRequestId, newSignToken, publicLook, sha256Hex, tokenHash, type SignRequest } from "../lib/sign-link/domain";
import { SIGN_LINK_LEGAL } from "../lib/sign-link/legal";
import { appendCertificate, readPdfTail } from "../lib/sign-link/pdf";
import { signLinkDeps } from "../lib/sign-link/server";
import { cancelLink, createLink, declineLink, linkStatus, ownerPdf, peekLink, publicDocument, publicSignedPdf, relink, signLink, viewLink, type SignLinkDeps } from "../lib/sign-link/service";
import { memorySignStore } from "../lib/sign-link/store";
import { TALK_ATTACH } from "../lib/talk/attach";
import { readyTools, TALK_TOOLS, type TalkToolContext } from "../lib/talk/tools";
import { WORK_ATTACHMENT_LIMIT } from "../lib/work/intake";
import { AI_CONSENT_EXEMPT } from "../lib/consent/ai-routes";
import { FEATURE_SWITCHES } from "../ops/feature-switches";
import { ko } from "../lib/i18n/messages/ko";

/*
 * 자체 서명 링크(lib/sign-link) — 업체 · 열쇠 · 실제 AI 0. 메모리 저장소 · 실제 PDF 그리개(나눔고딕)로 도구 → 카드 → 링크 → 받은 사람 서명 → 서명본까지 끝까지.
 *   1) 토큰: 서버가 만든 128비트 이상 난수 · 저장소에는 해시만(행 어디에도 원래 토큰 없음) · 마이그레이션에도 원래 토큰 칸이 없다
 *   2) 틀린 · 지난 · 취소된 링크는 모두 같은 'gone'(같은 404) — 열람 기록도 남지 않는다
 *   3) 서명은 한 번만 · 서명 뒤에는 서명본 보기만 · 요청한 손님은 서명 전까지 취소 · 새 링크를 받으면 옛 링크는 gone
 *   4) 서명 때 문서를 다시 그려 지문이 같아야(바뀌었으면 거절) · 서명본 = 원본 바이트 그대로 + 확인서 쪽 · 요청한 계정 모음함에 한 번만
 *   5) 이름은 요청과 같아야 · 동의 표시 · 서명 그림 상한(획 · 점 · 칸) · 하루 상한 · PDF 크기 상한 = 기존 첨부 상한
 *   6) 공개 길: 사이트 밖 막기 · 횟수 제한 · 캐시 금지 · 검색 막기 · Referrer 막기 · 토큰을 주소가 아니라 몸으로 · 기록 함수(console) 없음
 *   7) AI 없음: '막지 않는 길' 표에 /api/sign · 서명 모듈은 AI 모듈을 가져오지 않는다
 *   8) 안내 글: '공동인증서가 아니라 일반 전자서명' 한 줄 · 법으로 정한 방식 한 줄 · 근거 조문은 확인한 날 · law.go.kr 주소가 있는 표에서만
 *   9) 스위치: 꺼지면 서버 부품 없음(404) · 도구는 예전 설명 · 모양 그대로 · 켜면 받을 곳 없이 이름만 · 카드 종류 그대로(outbound · sign)
 *  10) 카드 · 기록: 링크(토큰)는 카드에 저장되지 않는다 · AI 에게 다시 가는 줄에도 없다
 *  11) DB: 새 표는 스위치를 켤 때만 필요 — 꺼져 있으면 표가 없어도 상태 점검은 '선택'(ready 유지) · 기능 스위치 표에 owner
 *  12) 연결 화면: 모두싸인은 숨김(까닭 한 줄) — 이미 연결한 계정에만(연결 길 · 코드는 그대로)
 */
const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`  ✓ ${name}`); } catch (error) { failures.push(name); console.error(`  ✗ ${name}\n    ${error instanceof Error ? error.message : String(error)}`); }
}

const FONT = new Uint8Array(readFileSync(join(ROOT, "public/fonts/NanumGothic-Regular.ttf")));
const KEY = "sign-link-test-key";
const OWNER = "owner-hash-a", OTHER = "owner-hash-b";
const SPEC = (body: string) => ({ title: "근로계약서", sections: [{ title: "1. 계약 기간", blocks: [{ type: "paragraph", text: body }] }] }) as never;
const STROKES = [[40, 300, 120, 80, 220, 320, 330, 90, 460, 300], [520, 200, 700, 220, 900, 180]];
const META = { ip: "203.0.113.7", agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" };

type World = { deps: SignLinkDeps; saved: Array<{ owner: string; title: string; bytes: Uint8Array }>; clock: { now: number }; docs: Map<string, string>; tokens: string[]; daily: Map<string, number>; store: ReturnType<typeof memorySignStore> };
function world(options: { daily?: number } = {}): World {
  const store = memorySignStore();
  const saved: World["saved"] = [], clock = { now: Date.parse("2026-12-09T03:00:00Z") }, docs = new Map([[`${OWNER}:doc-1:1`, "2027년 1월 1일부터 12월 31일까지 일한다."]]);
  const tokens: string[] = [], daily = new Map<string, number>(), onceSeen = new Set<string>();
  const deps: SignLinkDeps = {
    now: () => clock.now, store, key: KEY, newId: newRequestId,
    newToken: () => { const token = newSignToken(); tokens.push(token); return token; },
    countDaily: async (owner) => { const used = (daily.get(owner) ?? 0) + 1; daily.set(owner, used); return used <= (options.daily ?? 10); },
    once: async (bucket, id) => { const key = `${bucket}:${id}`; if (onceSeen.has(key)) return false; onceSeen.add(key); return true; },
    readPdf: async (owner, artifactId, version, docDate) => { const body = docs.get(`${owner}:${artifactId}:${version}`); return body ? (await renderDocFile(SPEC(body), "pdf", { today: docDate, font: async () => FONT })).bytes : null; },
    font: async () => FONT,
    saveSigned: async (owner, title, bytes) => { saved.push({ owner, title, bytes }); return `art_${saved.length}xx`; },
  };
  return { deps, saved, clock, docs, tokens, daily, store };
}
const ask = (over: Partial<SignTicket> = {}) => signSignTicket({ v: 1, kind: "sign", stage: "ask", id: `call-${Math.random().toString(36).slice(2)}`, owner: OWNER, provider: "own", artifactId: "doc-1", version: 1, title: "근로계약서", signer: { name: "김민수", via: "link", contact: "" }, days: 7, exp: Date.parse("2026-12-09T03:30:00Z"), ...over }, KEY);
const tokenOf = (link: string) => link.replace("/sign/", "");
/** 증분 갱신 뒤 쪽 수 — 덧붙인 부분의 마지막 Pages 객체 /Count */
const appendedCount = (pdf: Uint8Array, from: number) => { const tail = new TextDecoder("latin1").decode(pdf.subarray(from)); const hits = [...tail.matchAll(/\/Type\s*\/Pages[^]*?\/Count\s+(\d+)/g)]; return hits.length ? Number(hits[hits.length - 1][1]) : -1; };
async function made(w: World, mark: unknown = null) {
  const out = await createLink(OWNER, await ask(), mark, META, w.deps);
  assert.ok(out.ok, `링크를 만들지 못함: ${JSON.stringify(out)}`);
  return out as { ok: true; live: string; link: string };
}

async function main() {
  console.log("자체 서명 링크(lib/sign-link)");

  await rule("1) 토큰은 128비트 이상 난수 · 저장소 · 표에는 해시만", async () => {
    const seen = new Set(Array.from({ length: 200 }, () => newSignToken()));
    assert.equal(seen.size, 200, "겹치지 않는다");
    for (const token of seen) { assert.ok(isSignToken(token)); assert.ok(token.length * 6 >= 128, "43자 base64url = 256비트"); }
    assert.ok(read("lib/sign-link/domain.ts").includes("crypto.getRandomValues(new Uint8Array(32))"), "서버의 암호 난수 32바이트");
    const w = world();
    const out = await made(w);
    const token = tokenOf(out.link);
    const row = await w.store.byTokenHash(await tokenHash(token));
    assert.ok(row, "해시로 찾는다");
    assert.notEqual(row!.tokenHash, token);
    assert.ok(!JSON.stringify(row).includes(token), "행 어디에도 원래 토큰이 없다");
    assert.ok(!JSON.stringify(await w.store.events(row!.id)).includes(token), "기록에도 없다");
    assert.ok(!out.live.includes(token), "보낸 뒤 표에도 없다");
    const sql = read("supabase/migrations/20261211110000_sign_requests.sql");
    assert.match(sql, /token_hash\s+text not null/);
    assert.ok(!/\btoken\s+text/.test(sql), "원래 토큰 칸이 없다");
    assert.match(sql, /token_hash ~ '\^\[0-9a-f\]\{64\}\$'/, "해시 모양만 받는다");
  });

  await rule("2) 틀린 · 지난 · 취소된 링크는 같은 gone — 열람 기록도 없다", async () => {
    const w = world();
    assert.equal(await viewLink("x".repeat(43), META, w.deps), null, "없는 토큰");
    assert.equal(await viewLink("../../etc", META, w.deps), null, "모양이 틀린 토큰");
    assert.equal(await peekLink(newSignToken(), w.deps), "gone");
    const late = await made(w);
    w.clock.now += 8 * 24 * 3600_000;
    assert.equal(await viewLink(tokenOf(late.link), META, w.deps), null, "지난 링크");
    assert.equal(await publicDocument(tokenOf(late.link), w.deps), null);
    const lateSign = await signLink(tokenOf(late.link), { name: "김민수", consent: true, strokes: STROKES }, META, w.deps);
    assert.deepEqual(lateSign, { ok: false, error: "gone" });
    const w2 = world();
    const canceled = await made(w2);
    assert.ok((await cancelLink(OWNER, canceled.live, META, w2.deps)).ok);
    assert.equal(await viewLink(tokenOf(canceled.link), META, w2.deps), null, "취소된 링크");
    const row = (await w2.store.byTokenHash(await tokenHash(tokenOf(canceled.link))))!;
    assert.equal(row.openedAt, null, "gone 은 열람으로 치지 않는다");
    // 화면 · API 의 404 는 한 모양
    const api = read("app/api/sign/route.ts");
    assert.ok((api.match(/\bgone\(\)/g) ?? []).length >= 5, "모든 gone 이 같은 함수");
    assert.ok(!/status: 40[13]|status: 410/.test(api), "다른 실패 코드로 갈라지지 않는다");
    assert.ok(read("app/sign/[token]/page.tsx").includes('=== "gone") notFound()'), "화면도 같은 404");
    assert.equal(publicLook(null, 0), "gone");
  });

  await rule("3) 서명은 한 번만 · 서명 뒤에는 보기만 · 취소는 서명 전까지 · 새 링크면 옛 링크 gone", async () => {
    const w = world();
    const out = await made(w);
    const token = tokenOf(out.link);
    const view = await viewLink(token, META, w.deps);
    assert.equal(view?.look, "open");
    assert.ok(!JSON.stringify(view).includes(OWNER) && !JSON.stringify(view).includes("203.0.113"), "받은 사람 화면 값에 계정 · IP 없음");
    assert.equal((await linkStatus(OWNER, out.live, w.deps) as { opened: boolean }).opened, true, "열람이 카드에 보인다");
    const first = await signLink(token, { name: " 김 민수 ", consent: true, strokes: STROKES }, META, w.deps);
    assert.ok(first.ok, JSON.stringify(first));
    const again = await signLink(token, { name: "김민수", consent: true, strokes: STROKES }, META, w.deps);
    assert.deepEqual(again, { ok: false, error: "already" });
    assert.deepEqual(await declineLink(token, { reason: "later" }, META, w.deps), { ok: false, error: "already" });
    assert.equal((await viewLink(token, META, w.deps))?.look, "signed");
    assert.ok((await publicSignedPdf(token, w.deps))?.ok, "서명 뒤 서명본 받기");
    assert.deepEqual(await cancelLink(OWNER, out.live, META, w.deps), { ok: false, error: "not_waiting" }, "서명 뒤에는 취소 못 함");
    // 남의 계정은 내 요청을 읽지도 취소하지도 못한다
    assert.deepEqual(await linkStatus(OTHER, out.live, w.deps), { ok: false, error: "not_found" });
    // 새 링크
    const w2 = world();
    const two = await made(w2);
    const fresh = await relink(OWNER, two.live, META, w2.deps);
    assert.ok(fresh.ok);
    assert.equal(await viewLink(tokenOf(two.link), META, w2.deps), null, "옛 링크는 gone");
    assert.equal((await viewLink(tokenOf((fresh as { link: string }).link), META, w2.deps))?.look, "open");
    // 거절
    const w3 = world();
    const three = await made(w3);
    assert.deepEqual(await declineLink(tokenOf(three.link), { reason: "아무 글" }, META, w3.deps), { ok: false, error: "bad_reason" }, "까닭은 고르는 값만");
    assert.ok((await declineLink(tokenOf(three.link), { reason: "content" }, META, w3.deps)).ok);
    assert.equal((await linkStatus(OWNER, three.live, w3.deps) as { state: string }).state, "declined");
  });

  await rule("4) 문서가 바뀌면 서명 거절 · 서명본 = 원본 그대로 + 확인서 · 요청한 계정 모음함에 한 번만", async () => {
    const w = world();
    const changed = await made(w);
    w.docs.set(`${OWNER}:doc-1:1`, "바뀐 내용");
    assert.deepEqual(await signLink(tokenOf(changed.link), { name: "김민수", consent: true, strokes: STROKES }, META, w.deps), { ok: false, error: "doc_changed" });
    assert.equal(await publicDocument(tokenOf(changed.link), w.deps), null, "바뀐 문서는 보여 주지도 않는다");
    const w2 = world();
    const out = await made(w2, { name: "박사장", strokes: STROKES });
    const row0 = (await w2.store.byTokenHash(await tokenHash(tokenOf(out.link))))!;
    const doc = await publicDocument(tokenOf(out.link), w2.deps);
    assert.equal(await sha256Hex(doc!.bytes), row0.docHash, "보여 주는 문서 = 요청 때 지문");
    // 날짜가 바뀐 다음 날에도 같은 바이트(요청 때 날짜로 다시 그린다)
    w2.clock.now += 26 * 3600_000;
    assert.ok((await signLink(tokenOf(out.link), { name: "김민수", consent: true, strokes: STROKES }, META, w2.deps)).ok);
    assert.equal(w2.saved.length, 1, "서명할 때 바로 모음함에");
    assert.equal(w2.saved[0].owner, OWNER, "요청한 계정에만");
    const signed = w2.saved[0].bytes;
    assert.equal(await sha256Hex(signed.subarray(0, row0.docBytes)), row0.docHash, "앞부분 = 원본 바이트 그대로");
    assert.equal(appendedCount(signed, row0.docBytes), row0.pages + 1, "확인서 한 쪽이 붙었다");
    await linkStatus(OWNER, out.live, w2.deps); await linkStatus(OWNER, out.live, w2.deps);
    assert.equal(w2.saved.length, 1, "상태를 여러 번 읽어도 한 번만");
    const pdf = await ownerPdf(OWNER, out.live, w2.deps);
    assert.ok(pdf.ok && Buffer.compare(Buffer.from(pdf.bytes), Buffer.from(signed)) === 0, "카드의 서명본 = 모음함 바이트");
    const row = (await w2.store.byTokenHash(await tokenHash(tokenOf(out.link))))!;
    assert.equal(row.signedHash, await sha256Hex(signed));
    const cert = certificateOf(row, await w2.store.events(row.id));
    const text = JSON.stringify(cert);
    for (const need of [row.title, row.docHash, row.id, "김민수", "박사장", "203.0.113.7", "iPhone", "(KST)"]) assert.ok(text.includes(need), `확인서에 ${need}`);
    assert.equal(cert.blocks.filter((block) => block.signature).length, 2, "두 사람 서명 그림");
  });

  await rule("5) 이름 · 동의 · 그림 · 하루 상한 · PDF 크기 상한", async () => {
    const w = world({ daily: 2 });
    const out = await made(w);
    const token = tokenOf(out.link);
    assert.deepEqual(await signLink(token, { name: "김민수", consent: false, strokes: STROKES }, META, w.deps), { ok: false, error: "no_consent" });
    assert.deepEqual(await signLink(token, { name: "김민호", consent: true, strokes: STROKES }, META, w.deps), { ok: false, error: "name_mismatch" });
    assert.deepEqual(await signLink(token, { name: "김민수", consent: true, strokes: [[1, 1, 2, 2]] }, META, w.deps), { ok: false, error: "bad_strokes" }, "점 하나 같은 낙서");
    assert.equal(cleanStrokes([[0, 0, 1001, 0]]), null, "칸 밖 좌표");
    assert.equal(cleanStrokes([[0, 0, 10.5, 0]]), null, "정수만");
    assert.equal(cleanStrokes(Array.from({ length: SIGN_LIMITS.strokes + 1 }, () => [0, 0, 100, 100])), null, "획 수 상한");
    assert.equal(cleanStrokes([Array.from({ length: (SIGN_LIMITS.points + 1) * 2 }, (_, i) => (i % 2 ? i % 400 : i % 1000))]), null, "점 수 상한");
    assert.ok(cleanStrokes(STROKES));
    assert.ok((await createLink(OWNER, await ask(), null, META, w.deps)).ok);
    assert.deepEqual(await createLink(OWNER, await ask(), null, META, w.deps), { ok: false, error: "daily_limit" });
    const same = await ask({ id: "fixed-card" });
    const w2 = world();
    assert.ok((await createLink(OWNER, same, null, META, w2.deps)).ok);
    assert.deepEqual(await createLink(OWNER, same, null, META, w2.deps), { ok: false, error: "already" }, "같은 카드 두 번");
    assert.deepEqual(await createLink(OWNER, await ask(), { name: "박사장", strokes: [[1, 1, 2, 2]] }, META, w2.deps), { ok: false, error: "bad_mark" }, "내 서명도 같은 검사");
    assert.deepEqual(await createLink(OTHER, await ask(), null, META, w2.deps), { ok: false, error: "bad_ticket" }, "남의 표");
    assert.deepEqual(await createLink(OWNER, await ask({ provider: "modusign" }), null, META, w2.deps), { ok: false, error: "bad_ticket" }, "업체 표는 이 길로 오지 않는다");
    assert.equal(SIGN_LIMITS.pdfBytes, WORK_ATTACHMENT_LIMIT, "기존 첨부 상한과 같은 값");
    assert.equal(SIGN_LIMITS.pdfBytes, TALK_ATTACH.fileBytes);
    const big = world();
    big.deps.readPdf = async () => { const bytes = new Uint8Array(SIGN_LIMITS.pdfBytes + 1); bytes.set(new TextEncoder().encode("%PDF-")); return bytes; };
    assert.deepEqual(await createLink(OWNER, await ask(), null, META, big.deps), { ok: false, error: "too_big" });
    assert.equal(signLinkDaily({}), 10);
    assert.equal(signLinkDaily({ SIGN_LINK_DAILY: "9999" }), 100);
  });

  await rule("6) 공개 길: 사이트 밖 막기 · 횟수 제한 · 캐시 · 검색 · Referrer 막기 · 토큰은 몸으로 · 기록 함수 없음", () => {
    const api = read("app/api/sign/route.ts");
    for (const need of ["crossSiteBlocked(request)", "enforceRateLimit(\"sign-link-public\"", "enforceRateLimit(\"sign-link-submit\"", "no-store", "noindex", "\"Referrer-Policy\": \"no-referrer\""]) assert.ok(api.includes(need), `API 에 ${need}`);
    assert.ok(!/params|searchParams/.test(api.replace(/\/\*[\s\S]*?\*\//g, "")), "토큰을 주소에서 읽지 않는다(몸으로)");
    const page = read("app/sign/[token]/page.tsx");
    assert.ok(page.includes("robots: { index: false, follow: false") && page.includes('referrer: "no-referrer"') && page.includes('dynamic = "force-dynamic"'), "화면: 검색 · Referrer · 캐시 막기");
    const view = read("app/sign/[token]/SignView.tsx");
    assert.ok(view.includes('referrerPolicy: "no-referrer"'));
    assert.ok(view.includes("}, [token]);") && !/\}, \[token, tr\]\);/.test(view), "열람은 한 번만 읽는다(번역 함수를 의존에 넣으면 되풀이 호출 → 횟수 제한)");
    assert.ok(view.includes("res.status === 404) setGone(true)"), "404 일 때만 없는 링크 화면 — 잠깐 막힘(429) · 연결 끊김은 다른 글");
    const mw = read("middleware.ts");
    assert.ok(mw.includes("return withSecurityHeaders(signLinkHeaders(request.nextUrl.pathname, response));") && mw.includes('"Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow"'));
    assert.ok(mw.includes('if (response.headers.get("Referrer-Policy") !== "no-referrer")'), "보안 헤더가 서명 링크의 no-referrer 를 덮어쓰지 않는다");
    assert.ok(signLinkPath("/sign/abc") && signLinkPath("/api/sign") && !signLinkPath("/signup"));
    assert.ok(read("components/support-chat-visibility.ts").includes('pathname.startsWith("/sign/")'), "상담 창(주소를 싣는 위젯)이 서명 화면에 없다");
    const files = ["app/api/sign/route.ts", "app/sign/[token]/page.tsx", "app/sign/[token]/SignView.tsx", "app/plan/talk/TalkOwnSign.tsx", ...readdirSync(join(ROOT, "lib/sign-link")).map((name) => `lib/sign-link/${name}`)];
    for (const file of files) assert.ok(!/console\.(log|info|warn|error)/.test(read(file)), `${file} 에 기록 함수가 없다(토큰이 로그에 남지 않게)`);
  });

  await rule("7) AI 를 부르지 않는다 — 막지 않는 길 표 · AI 모듈을 가져오지 않음", () => {
    assert.ok(AI_CONSENT_EXEMPT.some((row) => row.path === "/api/sign"), "막지 않는 길 표에 /api/sign");
    const files = ["app/api/sign/route.ts", "app/sign/[token]/page.tsx", "app/sign/[token]/SignView.tsx", ...readdirSync(join(ROOT, "lib/sign-link")).map((name) => `lib/sign-link/${name}`)];
    for (const file of files) assert.ok(!/from "[^"]*(\/llm|anthropic|\/talk\/engine|\/agent\/remote\/service)[^"]*"/.test(read(file)), `${file} 가 AI 모듈을 가져오지 않는다`);
  });

  await rule("8) 안내 글 — 일반 전자서명 한 줄 · 법으로 정한 방식 한 줄 · 근거는 확인한 표에서만", () => {
    assert.match(ko["sign.kind"], /공동인증서\(옛 공인인증서\) 서명이 아니라 일반 전자서명/);
    assert.match(ko["sign.law"], /등기 · 공증/);
    assert.ok(SIGN_LINK_LEGAL.length >= 2);
    for (const row of SIGN_LINK_LEGAL) {
      assert.match(row.checked, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(row.url.startsWith("https://www.law.go.kr/"), "국가법령정보센터 주소");
      assert.ok(row.text.length > 20 && row.act.startsWith("법률 제"));
    }
    assert.ok(SIGN_LINK_LEGAL.some((row) => row.law === "전자서명법" && row.article === "제3조"));
    assert.ok(SIGN_LINK_LEGAL.some((row) => row.law === "전자문서 및 전자거래 기본법" && row.article === "제4조"));
    // 확인서 · 서버 글이 인용하는 '법 제N조'는 모두 표에 있다
    const cited = [...read("lib/sign-link/copy.ts").matchAll(/([가-힣 ]+법) (제\d+조(?:의\d+)?)/g)].map((hit) => `${hit[1].trim()} ${hit[2]}`);
    for (const cite of cited) assert.ok(SIGN_LINK_LEGAL.some((row) => cite.endsWith(`${row.law} ${row.article}`)), `표에 없는 인용: ${cite}`);
    const cert = JSON.stringify(certificateOf({ id: "SL-AAAAAAAAAAAA", title: "t", docHash: "0".repeat(64), docBytes: 1, pages: 1, signerName: "a", senderName: "", ownerMark: null, signerMark: null, createdAt: new Date(0).toISOString(), expiresAt: new Date(0).toISOString(), openedAt: null } as unknown as SignRequest, []));
    assert.ok(cert.includes("공동인증서(옛 공인인증서) 서명이 아니라 일반 전자서명") && cert.includes("전자서명법 제3조"));
  });

  await rule("9) 스위치 — 꺼지면 부품 없음 · 도구는 예전 그대로 / 켜면 이름만으로 링크 카드", async () => {
    assert.equal(signLinkEnabled({}), false, "기본 꺼짐");
    assert.equal(signLinkDeps("http://127.0.0.1", { AUTH_PROJECT_SECRET: "x" }), null, "꺼지면 서버 부품 없음 → 404");
    const said = ["이 계약서 김민수님께 서명 받아 줘. 나는 박사장이야"];
    const cards: TalkOutboundCard[] = [];
    const tickets: Array<Record<string, unknown>> = [];
    const base = { document: async () => ({ artifactId: "doc-1", version: 1, title: "근로계약서" }), texting: async () => null, templates: async () => [], signing: async () => null, textTicket: async () => "x", signTicket: async (spec: Record<string, unknown>) => { tickets.push(spec); return signSignTicket({ v: 1, kind: "sign", stage: "ask", owner: OWNER, exp: Date.now() + 60_000, ...spec } as SignTicket, KEY); } };
    const ctx = (own: boolean) => ({ ownerHash: OWNER, planId: null, said, store: {} as never, remoteAvailable: false, now: () => new Date(), emit: (event: { card: TalkOutboundCard }) => cards.push(event.card), integrations: { ...base, ...(own ? { ownSign: true, canText: false } : {}) } } as unknown as TalkToolContext);
    // 꺼짐: 예전 설명 · 모양(받을 곳 필수), 받을 곳이 없으면 묻는다
    assert.equal(REQUEST_SIGNATURE_TOOL.shape?.(ctx(false)) ?? null, null);
    assert.deepEqual((REQUEST_SIGNATURE_TOOL.input_schema as { required: string[] }).required, ["document", "signer_name", "signer_contact"]);
    assert.match(REQUEST_SIGNATURE_TOOL.description, /모두싸인/);
    const off = await REQUEST_SIGNATURE_TOOL.run!(ctx(false), { document: "latest", signer_name: "김민수" }, "c0") as { error?: string };
    assert.ok(off.error, "꺼져 있으면 받을 곳 없이는 카드가 없다(예전 그대로)");
    assert.equal(cards.length, 0);
    // 켬: 받을 곳 없이 이름만 · 카드 종류 그대로 · provider own
    const shaped = REQUEST_SIGNATURE_TOOL.shape?.(ctx(true));
    assert.ok(shaped && !(shaped.input_schema as { required: string[] }).required.includes("signer_contact"));
    const out = await REQUEST_SIGNATURE_TOOL.run!(ctx(true), { document: "latest", signer_name: "김민수", sender_name: "박사장" }, "c1") as { status?: string };
    assert.equal(out.status, "waiting_for_approval");
    // 2026-12-10 점검 14차 23: 서명 카드는 늘 서명할 문서 카드와 같은 차례에 — 이 차례에 문서 카드가 없었으니 코드가 그 문서 카드를 같이 낸다
    const signCards = () => cards.filter((card) => card.kind === "outbound");
    assert.equal(signCards().length, 1);
    assert.ok(cards.some((card) => (card as unknown as { kind: string; artifactId?: string }).kind === "artifact" && (card as unknown as { artifactId?: string }).artifactId === "doc-1"), "서명할 문서 카드가 같은 차례에");
    assert.equal(signCards()[0].kind, "outbound"); assert.equal(signCards()[0].mode, "sign"); assert.equal(signCards()[0].via, "link");
    assert.equal(tickets[0].provider, "own"); assert.equal(tickets[0].sender, "박사장");
    const ticket = await readSignTicket(signCards()[0].ticket, KEY, Date.now());
    assert.equal(ticket?.signer.via, "link");
    const notSaid = await REQUEST_SIGNATURE_TOOL.run!(ctx(true), { document: "latest", signer_name: "이영희" }, "c2") as { error?: string };
    assert.ok(notSaid.error, "말하지 않은 이름은 안 된다");
    const fake = await REQUEST_SIGNATURE_TOOL.run!(ctx(true), { document: "latest", signer_name: "김민수", sender_name: "최대표" }, "c3") as { status?: string };
    assert.equal(fake.status, "waiting_for_approval");
    assert.ok(!signCards()[1].rows.some((row) => row.value === "최대표"), "말하지 않은 보낸 사람 이름은 싣지 않는다");
    // 서명 링크만 켜지고 보내기가 꺼졌으면 문자 도구는 AI 에게 가지 않는다
    const names = readyTools(TALK_TOOLS, ctx(true)).map((tool) => tool.name);
    assert.ok(names.includes("request_signature") && !names.includes("send_text"));
    assert.ok(SEND_TEXT_TOOL.available!(ctx(false)), "보내기 길(canText 없음)은 예전 그대로");
    // 엔진이 shape 를 쓴다
    assert.ok(read("lib/talk/engine.ts").includes("tool.shape?.(context)"));
  });

  await rule("10) 카드 · 기록에 링크(토큰)가 없다", async () => {
    const w = world();
    const out = await made(w);
    const token = tokenOf(out.link);
    const card = cleanOutboundCard({ kind: "outbound", id: "c1", mode: "sign", via: "link", title: "서명 요청", line: "l", emoji: "✍️", site: "", rows: [], verb: "서명 링크 만들기", question: "q", ticket: await ask(), chosen: "approve", live: out.live, state: "waiting", link: out.link, url: `https://x/sign/${token}` });
    assert.ok(card);
    assert.ok(!JSON.stringify(card).includes(token), "저장 정리에서 링크가 빠진다");
    assert.equal(card!.via, "link");
    assert.ok(!outboundHistory(card!).includes(token) && outboundHistory(card!).includes("서명 링크 카드"));
    assert.ok(!read("app/plan/talk/TalkOwnSign.tsx").includes("link: reply.link"), "카드 저장(onSave)에 링크를 넣지 않는다");
  });

  await rule("11) DB — 스위치가 꺼져 있으면 표가 없어도 '선택'(ready 유지) · 켜면 필요 · 기능 스위치 표 owner", () => {
    const check = MIGRATION_CHECKS.find((row) => row.file === "20261211110000_sign_requests.sql");
    assert.ok(check && check.onlyWhen?.env === "SIGN_LINK_ENABLED");
    assert.deepEqual(check!.tables, ["sign_requests", "sign_events"]);
    const lookup = { table: (name: string) => (name.startsWith("sign_") ? "missing" as const : "ok" as const), column: () => "ok" as const, fn: () => "ok" as const };
    const off = evaluateMigrations(lookup, {}).find((row) => row.file === check!.file)!;
    assert.equal(off.status, "optional", "꺼져 있으면 없어도 준비 상태를 막지 않는다");
    const on = evaluateMigrations(lookup, { SIGN_LINK_ENABLED: "1" }).find((row) => row.file === check!.file)!;
    assert.equal(on.status, "missing", "켜면 표가 있어야");
    const sql = read("supabase/migrations/20261211110000_sign_requests.sql");
    for (const table of ["sign_requests", "sign_events"]) {
      assert.ok(sql.includes(`alter table public.${table} enable row level security;`) && sql.includes(`revoke all on public.${table} from public, anon, authenticated;`) && sql.includes(`grant all on public.${table} to service_role;`), `${table}: 서비스 열쇠만`);
    }
    const row = FEATURE_SWITCHES.find((item) => item.env === "SIGN_LINK_ENABLED");
    assert.equal(row?.state, "on"); // 2026-12-09 사장님 OK 로 켬 — 처리방침에 서명 줄이 있어야 한다
    assert.ok(/서명 링크\(선택\)/.test(read("lib/platform-legal/domain.ts")) && /서명 링크의 서명 요청/.test(read("lib/platform-legal/domain.ts")), "켠 스위치는 처리방침의 수집 · 보관 줄과 함께 간다");
    assert.ok(read("lib/account-delete.ts").includes('optionalDelete("sign_requests", "owner_hash", ownerHash)'), "탈퇴하면 지운다");
  });

  await rule("12) 연결 화면 — 모두싸인은 숨김(까닭 한 줄) · 이미 연결한 계정에만(연결 길 · 코드는 그대로)", () => {
    const modusign = findIntegration("modusign");
    assert.ok(modusign?.hidden?.why && modusign.hidden.why.length > 10);
    assert.equal(findIntegration("solapi")?.hidden, undefined, "문자 쪽은 그대로");
    const service = read("lib/integrations/service.ts");
    assert.ok(service.includes("!entry.hidden || rows.some((row) => row.provider === entry.id)"));
    assert.ok(read("app/plan/my/apps/IntegrationsSection.tsx").includes('data-integrations-row="sign-link"'), "서명 링크 한 줄");
    // 규칙: 앱 줄(.row)은 칸 셋(아이콘 · 글 · 오른쪽 표시) — 아이콘 칸이 빠지면 글이 40px 칸에 들어가 잘린다(2026-12-09 운영에서 "서…")
    for (const file of readdirSync(join(ROOT, "app/plan/my/apps")).filter((name) => name.endsWith(".tsx"))) {
      const src = read(`app/plan/my/apps/${file}`);
      for (const part of src.split("className={styles.row}").slice(1)) {
        const body = part.slice(0, part.search(/<\/(button|a|Link)>/));
        assert.ok(/<AppTile |styles\.tileAsk/.test(body), `${file}: 아이콘 칸이 없는 줄 — ${body.slice(0, 80)}`);
      }
    }
  });

  await rule("13) PDF — 우리 그리개 모양만 받는다 · 증분 갱신 뒤에도 다시 읽힌다", async () => {
    const pdf = (await renderDocFile(SPEC("내용"), "pdf", { today: "2026-12-09", font: async () => FONT })).bytes;
    const tail = readPdfTail(pdf);
    assert.ok(tail && tail.count >= 1);
    assert.equal(readPdfTail(new TextEncoder().encode("not a pdf at all ".repeat(10))), null);
    const out = appendCertificate(pdf, FONT, { title: "전자서명 확인서", lead: "한글", blocks: [{ heading: "문서", rows: [{ label: "이름", value: "김민수" }], signature: { caption: "서명", strokes: STROKES } }], notes: ["끝"] });
    assert.equal(appendedCount(out, pdf.length), tail!.count + 1);
    assert.equal(Buffer.compare(Buffer.from(out.subarray(0, pdf.length)), Buffer.from(pdf)), 0, "원본은 앞에 그대로");
    assert.ok(new TextDecoder("latin1").decode(out.subarray(out.length - 200)).includes(`/Prev ${tail!.prev}`), "/Prev 로 원본 xref 를 잇는다");
    const again = appendCertificate(pdf, FONT, { title: "전자서명 확인서", lead: "한글", blocks: [{ heading: "문서", rows: [{ label: "이름", value: "김민수" }], signature: { caption: "서명", strokes: STROKES } }], notes: ["끝"] });
    assert.equal(Buffer.compare(Buffer.from(out), Buffer.from(again)), 0, "같은 값이면 같은 바이트(서명본 지문을 다시 셀 수 있다)");
  });

  // 파일 크기 안내(새 의존성 없음)
  assert.ok(statSync(join(ROOT, "lib/sign-link/pdf.ts")).size < 40_000);
  if (failures.length) { console.error(`\n실패 ${failures.length}개: ${failures.join(" · ")}`); process.exit(1); }
  console.log("\n자체 서명 링크 규칙 모두 통과");
}

void main();
