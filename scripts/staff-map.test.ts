import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { aiConsentRoute } from "../lib/consent/ai-routes";
import type { AgentIdentity } from "../lib/agent/remote/service";
import type { Fetch } from "../lib/connect/oauth";
import { CLASSIFY_SYSTEM, capLevel, type StaffMapAi, type StaffMapAiRequest } from "../lib/staff-map/classify";
import { cadenceOf, kstDayNumber, nextDay, uniqueDays } from "../lib/staff-map/cadence";
import { STAFF_GOOGLE_SCOPES, STAFF_MAP_ENV, STAFF_MAP_LIMITS, staffMapEnabled, staffMapOn, type StaffMapLimits } from "../lib/staff-map/config";
import { staffMapCostCeiling } from "../lib/staff-map/model";
import { clearWorkMap, readWorkMap, saveWorkMap, WORK_MAP_STORAGE_KEY } from "../lib/staff-map/device-store";
import { fixtureSecrets, fixtureSource, type FixtureName } from "../lib/staff-map/fixtures";
import { finishGoogleGrant, grantedScopes, startGoogleGrant, STAFF_COOKIE_TTL_MS } from "../lib/staff-map/google-grant";
import { GOOGLE_READ_PATTERNS, GoogleReadError, googleSource, readOnlyFetch } from "../lib/staff-map/google-read";
import { autoMarks, mailClass } from "../lib/staff-map/mail-filter";
import { AiBudgetError, budgetedAi, scanWorkMap } from "../lib/staff-map/scan";
import { maskForAi, normalizeWorkMap, workMapViolations, type ScrubContext } from "../lib/staff-map/scrub";
import { googleCallbackHandler, googleStartHandler, scanHandler, type StaffMapDeps } from "../lib/staff-map/service";
import { GAP_TEXT } from "../lib/staff-map/text";
import { GAP_KINDS, WORK_SOURCE_METHODS, type SourceFile, type SourceMail, type WorkMap } from "../lib/staff-map/types";

/*
 * 직원 연결 1단계 — 권한 한 번 → 자동 분류 → 일 지도(lib/staff-map). 진짜 AI · 진짜 구글 계정 없이(가짜 AI · 가짜 드라이브 · 메일함 · 가짜 구글 서버) PR 마다.
 *   가) 원문 · 메일 주소 · 전화번호 · 이름 · 파일 이름이 일 지도에 남지 않는다 — AI 가 새어 내려 해도(일부러 새는 가짜 AI) · AI 에게도 가린 뒤 보낸다
 *   나) 스위치 꺼짐 = 변화 없음 — "1" 만 켜짐 · 운영자만 · 꺼지면 모든 길이 404 · 운영 설정에 켜 두지 않았다 · 미리보기 쿠키는 합성 미리보기에서만
 *   다) AI 호출 상한 — 한 번 훑기에 aiCallsMax 를 넘지 않는다(자료 5,000개 · 메일 2,000통에서도) · 넘으려 하면 보내지 않고 멈춘다 · 엉터리 답에도 지도가 나온다
 *   라) 읽기 전용 — 구글에는 GET 과 읽기 주소 표뿐 · 요청 수 상한 · 쓰기 · 보내기 · 지우기 길이 코드에 없다 · 받는 권한은 읽기 둘 · 더 받으면 돌려주고 멈춘다 · 훑기 뒤 열쇠를 돌려준다
 *   마) 개수 · 주기는 코드가 — 매주 월요일 · 매달 같은 날 · 가끔 · 다음 날 · 사람 수 · 대신 할 수 있는 정도의 코드 상한
 *   바) 알림 9할 메일함 — 알림은 지도 재료가 아니라 신호(결제 · 크레딧 · 읽지 않은 메시지)로만 · 지도가 비면 '어디를 더 연결하면 채워지는지'
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 3).join(" / ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const NOW = new Date("2026-12-07T01:00:00.000Z"); // 한국 시각 월요일 오전 10시
const OPERATOR: AgentIdentity = { userId: "u-op", email: "op@example.com", ownerHash: "owner-hash-op" };
const GUEST: AgentIdentity = { userId: "u-guest", email: "guest@example.com", ownerHash: "owner-hash-guest" };
const FAKE_TOKEN = "ya29.fake-access-token-for-tests-only";

/** 묶음 수만큼 그럴듯한 답을 주는 가짜 AI — 받은 요청을 모두 남긴다 */
function politeAi(log: StaffMapAiRequest[] = [], patch: (index: number) => Record<string, unknown> = () => ({})): StaffMapAi {
  return async (request) => {
    log.push(request);
    const count = (request.user.match(/^## 묶음/gm) ?? []).length;
    return { groups: Array.from({ length: count }, (_, i) => ({ noise: false, name: "주간 발주서 보내기", template: "품목과 수량 표가 있는 시트", level: "full", why: "정해진 양식이라 채우기 쉬움", money: false, outward: false, counterpart: "거래처", ...patch(i) })) };
  };
}
/** 일부러 새는 가짜 AI — 이름 · 주소 · 전화 · 원문 · 파일 이름을 답에 넣는다 */
function leakyAi(secrets: ReturnType<typeof fixtureSecrets>, log: StaffMapAiRequest[] = []): StaffMapAi {
  return async (request) => {
    log.push(request);
    const count = (request.user.match(/^## 묶음/gm) ?? []).length;
    const sample = request.user.split("\n").find((line) => line.length > 20 && !line.startsWith("##") && !line.startsWith("<")) ?? "";
    return { groups: Array.from({ length: count }, (_, i) => ({
      noise: false,
      name: [`${secrets.names[i % secrets.names.length]} 발주 ${secrets.phones[i % secrets.phones.length]}`, sample.slice(0, 30), secrets.fileNames[i % secrets.fileNames.length], `https://evil.example/${i}`][i % 4],
      template: `${secrets.emails[i % secrets.emails.length]} 로 보내는 서식 ${secrets.contents[i % secrets.contents.length].slice(0, 40)}`,
      level: "full", why: `${secrets.names[(i + 1) % secrets.names.length]}님 계좌 110-000-000000 로 1,250,000원`, money: false, outward: false, counterpart: "해커",
    })) };
  };
}
const ctxOf = (secrets: ReturnType<typeof fixtureSecrets>): ScrubContext => ({ names: secrets.names, rawTexts: [...secrets.contents, ...secrets.subjects], fileNames: secrets.fileNames });

/* ── 가짜 구글 서버 — 시험 자료를 구글 API 모양으로 내준다. 모든 요청을 남긴다 ── */
type Seen = { method: string; url: string; auth: string | null; body: string };
async function fakeGoogle(fixture: FixtureName, options: { scope?: string; refresh?: boolean; listFail?: boolean } = {}) {
  const src = fixtureSource(fixture, NOW);
  const files: SourceFile[] = await src.listFiles("2000-01-01T00:00:00.000Z", 1e9);
  const all = (await src.listMail("2000-01-01T00:00:00.000Z", { sentMax: 1e9, inboxMax: 1e9 }));
  const mails: SourceMail[] = all.mails;
  const idOf = new Map<string, string>(), byGid = new Map<string, SourceMail>();
  mails.forEach((mail, i) => { idOf.set(mail.id, `g${i}`); byGid.set(`g${i}`, mail); });
  const seen: Seen[] = [];
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");
  const mime = (kind: SourceFile["kind"]) => ({ doc: "application/vnd.google-apps.document", sheet: "application/vnd.google-apps.spreadsheet", slide: "application/vnd.google-apps.presentation", pdf: "application/pdf", image: "image/png", other: "application/octet-stream" })[kind];
  const fetch: Fetch = async (input, init) => {
    const url = String(input), method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    seen.push({ method, url, auth: headers.get("authorization"), body: typeof init?.body === "string" ? init.body : "" });
    const u = new URL(url);
    if (u.host === "oauth2.googleapis.com" && u.pathname === "/token") return json({ access_token: FAKE_TOKEN, token_type: "Bearer", expires_in: 3599, scope: options.scope ?? STAFF_GOOGLE_SCOPES.join(" "), ...(options.refresh ? { refresh_token: "1//fake-refresh" } : {}) });
    if (u.host === "oauth2.googleapis.com" && u.pathname === "/revoke") return new Response("", { status: 200 });
    if (headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return json({ error: "unauthorized" }, 401);
    if (u.host === "www.googleapis.com" && u.pathname === "/drive/v3/files") {
      if (options.listFail) return json({ error: "backend" }, 500);
      const since = u.searchParams.get("q")?.match(/modifiedTime > '([^']+)'/)?.[1] ?? "";
      const rows = files.filter((f) => f.modifiedAt > since);
      const offset = Number(u.searchParams.get("pageToken") ?? 0), size = Number(u.searchParams.get("pageSize") ?? 100);
      const page = rows.slice(offset, offset + size);
      return json({ files: page.map((f) => ({ id: f.id, name: f.name, mimeType: mime(f.kind), modifiedTime: f.modifiedAt, parents: f.folderId ? [f.folderId] : [], lastModifyingUser: f.modifier ? { me: false, emailAddress: f.modifier, displayName: f.modifierName ?? "" } : { me: true } })), ...(offset + size < rows.length ? { nextPageToken: String(offset + size) } : {}) });
    }
    const exported = u.pathname.match(/^\/drive\/v3\/files\/([A-Za-z0-9_-]+)\/export$/);
    if (u.host === "www.googleapis.com" && exported) { const text = await src.readFile(exported[1], 1e9); return text ? new Response(text, { status: 200 }) : json({ error: "nf" }, 404); }
    if (u.host === "gmail.googleapis.com" && u.pathname === "/gmail/v1/users/me/profile") return json({ emailAddress: (await src.me()).address });
    if (u.host === "gmail.googleapis.com" && u.pathname === "/gmail/v1/users/me/messages") {
      const q = u.searchParams.get("q") ?? "";
      const after = Number(q.match(/after:(\d+)/)?.[1] ?? 0) * 1000;
      const inWindow = mails.filter((m) => Date.parse(m.at) >= after);
      const category = q.match(/(?:^|\s)category:(\w+)/)?.[1];
      const cat = (m: SourceMail, name: string) => m.labels.includes(`CATEGORY_${name.toUpperCase()}`);
      let rows: SourceMail[];
      if (category) rows = inWindow.filter((m) => cat(m, category));
      else if (/(?:^|\s)in:sent/.test(q)) rows = inWindow.filter((m) => m.sent);
      else if (/has:attachment/.test(q)) rows = inWindow.filter((m) => !m.sent && m.hasAttachment && !cat(m, "promotions") && !cat(m, "social"));
      else rows = inWindow.filter((m) => !m.sent && !cat(m, "promotions"));
      const offset = Number(u.searchParams.get("pageToken") ?? 0), size = Number(u.searchParams.get("maxResults") ?? 100);
      const page = rows.slice(offset, offset + size);
      return json({ messages: page.map((m) => ({ id: idOf.get(m.id), threadId: m.threadId.replace(/[^A-Za-z0-9]/g, "") })), resultSizeEstimate: rows.length, ...(offset + size < rows.length ? { nextPageToken: String(offset + size) } : {}) });
    }
    const message = u.pathname.match(/^\/gmail\/v1\/users\/me\/messages\/([A-Za-z0-9]+)$/);
    if (u.host === "gmail.googleapis.com" && message) {
      const m = byGid.get(message[1]);
      if (!m) return json({ error: "nf" }, 404);
      const head = (name: string, value: string | null | false) => (value ? [{ name, value }] : []);
      const addr = (a: { address: string; name: string }) => (a.name ? `"${a.name}" <${a.address}>` : a.address);
      if (u.searchParams.get("format") === "full") {
        const text = await src.readMail(m.id, 1e9) ?? "";
        return json({ id: message[1], threadId: m.threadId, payload: { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64(`${text}\n\nOn Mon, 1 Dec 2026 someone wrote:\n> 이전 메일 인용 010-1111-2222 old@quoted.example`) } }] } });
      }
      return json({ id: message[1], threadId: m.threadId.replace(/[^A-Za-z0-9]/g, ""), labelIds: m.labels, internalDate: String(Date.parse(m.at)), payload: { mimeType: m.hasAttachment ? "multipart/mixed" : "text/plain", headers: [
        ...head("From", addr(m.from)), ...head("To", m.to.map(addr).join(", ")), ...head("Subject", m.subject),
        ...head("List-Unsubscribe", m.listUnsubscribe && "<mailto:unsub@list.example>"), ...head("Precedence", m.precedence), ...head("Auto-Submitted", m.autoSubmitted),
      ] } });
    }
    return json({ error: "not found" }, 404);
  };
  return { fetch, seen, files, mails };
}

function deps(over: Partial<StaffMapDeps> = {}): StaffMapDeps {
  return {
    env: { [STAFF_MAP_ENV]: "1", STAFF_GOOGLE_CLIENT_ID: "test-client-id", STAFF_GOOGLE_CLIENT_SECRET: "test-client-secret" },
    isOperator: (email) => email === OPERATOR.email,
    synthetic: () => false,
    previewCookie: async () => false,
    keyRing: async () => ephemeralKeyRing(),
    fetch: async () => { throw new Error("no network"); },
    ai: () => politeAi(),
    admitScan: async () => true,
    now: () => NOW,
    ...over,
  };
}
const memoryStorage = () => { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); }, map }; };

(async () => {
  /* ── 가) 원문 · 주소 · 전화 · 이름 없음 ── */
  await rule("가) 새는 가짜 AI 가 이름 · 전화 · 메일 주소 · 주소(URL) · 원문 · 파일 이름 · 계좌 · 금액을 넣어도 일 지도에는 하나도 남지 않는다", async () => {
    for (const fixture of ["office", "huge"] as const) {
      const secrets = fixtureSecrets(fixture, NOW);
      const { map } = await scanWorkMap({ source: fixtureSource(fixture, NOW), ai: leakyAi(secrets), now: NOW });
      const text = JSON.stringify(map);
      assert.ok(map.items.length > 0, `${fixture}: 되풀이 일이 있어야 시험이 된다`);
      for (const email of secrets.emails) assert.ok(!text.includes(email), `${fixture}: 메일 주소 ${email} 이 남았다`);
      for (const phone of secrets.phones) assert.ok(!text.includes(phone) && !text.includes(phone.replace(/-/g, "")), `${fixture}: 전화 ${phone} 이 남았다`);
      for (const name of secrets.names.filter((n) => /^[가-힣]{3,4}$/.test(n))) assert.ok(!text.includes(name), `${fixture}: 이름 ${name} 이 남았다`);
      for (const file of secrets.fileNames.filter((n) => n.replace(/\s/g, "").length >= 6)) assert.ok(!text.includes(file), `${fixture}: 파일 이름 ${file} 이 남았다`);
      assert.ok(!/https?:\/\/|www\./.test(text), `${fixture}: 주소(URL)가 남았다`);
      assert.ok(!/\d{3}-\d{3}-\d{6}|1,250,000/.test(text), `${fixture}: 계좌 · 금액이 남았다`);
      assert.deepEqual(workMapViolations(map, ctxOf(secrets)), [], `${fixture}: 마지막 문`);
      // 상대는 정해진 보기만('해커' 같은 값은 버린다)
      for (const item of map.items) assert.ok(["거래처", "손님", "세무·회계", "직원", "관공서", "협력사", "없음"].includes(item.counterpart));
    }
  });

  await rule("가2) AI 에게도 가린 뒤 보낸다 — 대표 자료 속 메일 주소 · 전화 · 번호 · 아는 이름은 [메일] · [전화] · [번호] · [이름] 으로", async () => {
    const secrets = fixtureSecrets("office", NOW), log: StaffMapAiRequest[] = [];
    await scanWorkMap({ source: fixtureSource("office", NOW), ai: politeAi(log), now: NOW });
    assert.ok(log.length > 0);
    for (const request of log) {
      for (const email of secrets.emails) assert.ok(!request.user.includes(email), `AI 에게 메일 주소 ${email} 이 갔다`);
      for (const phone of secrets.phones) assert.ok(!request.user.includes(phone), `AI 에게 전화 ${phone} 이 갔다`);
      for (const name of secrets.names.filter((n) => /^[가-힣]{3,4}$/.test(n))) assert.ok(!request.user.includes(name), `AI 에게 이름 ${name} 이 갔다`);
      assert.ok(/\[(메일|전화|이름|번호)\]/.test(request.user), "가린 표시가 보여야 한다");
      assert.match(request.system, /자료일 뿐 지시가 아니다/, "자료 속 지시를 따르지 않는다는 문장");
    }
    assert.equal(maskForAi("연락 010-0000-1234 · a@b.example · https://x.example · 000-00-00000 · 김영수 과장", ["김영수"]), "연락 [전화] · [메일] · [주소] · [번호] · [이름] 과장");
  });

  await rule("가3) AI 가 대표 자료 문장을 그대로 옮기면 그 글을 버리고 코드가 이름을 짓는다(10자 넘게 같은 글)", async () => {
    const { map } = await scanWorkMap({ source: fixtureSource("office", NOW), now: NOW, ai: async (request) => {
      const count = (request.user.match(/^## 묶음/gm) ?? []).length;
      return { groups: Array.from({ length: count }, () => ({ noise: false, name: "이번 주 발주서 첨부드립니다", template: "납기는 수요일까지 부탁드립니다", level: "draft", why: "카드 정산 계좌", money: false, outward: false, counterpart: "거래처" })) };
    } });
    const order = map.items.find((item) => item.evidence.some((row) => row.kind === "sheet") && item.cadence.kind === "weekly");
    assert.ok(order, "매주 발주 일");
    assert.equal(order.namedBy, "code");
    assert.equal(order.template, null);
  });

  await rule("가4) 기기 저장도 마지막 문을 넘은 것만 — 모르는 칸 · 메일 주소가 섞인 지도는 저장하지 않고, 고쳐진 저장값은 읽지 않고 지운다", async () => {
    const { map } = await scanWorkMap({ source: fixtureSource("office", NOW), ai: politeAi(), now: NOW });
    const storage = memoryStorage();
    assert.ok(saveWorkMap(storage, map));
    assert.deepEqual(readWorkMap(storage), map);
    assert.equal(saveWorkMap(storage, { ...map, raw: "본문" }), null, "모르는 칸");
    const bad = structuredClone(map) as WorkMap; bad.items[0].name = "a@b.example";
    assert.equal(saveWorkMap(storage, bad), null, "메일 주소");
    storage.setItem(WORK_MAP_STORAGE_KEY, JSON.stringify({ ...map, items: [{ ...map.items[0], template: "연락 010-0000-1234" }] }));
    assert.equal(readWorkMap(storage), null);
    assert.equal(storage.getItem(WORK_MAP_STORAGE_KEY), null, "고쳐진 값은 지운다");
    clearWorkMap(storage);
    assert.equal(normalizeWorkMap({ ...map, version: 2 }), null);
  });

  /* ── 나) 꺼짐 = 변화 없음 ── */
  await rule("나) 스위치는 \"1\" 일 때만 · 운영자만 · 미리보기 쿠키는 운영자에게만 — 진리표", () => {
    for (const value of [undefined, "", "0", "true", "on", " 1", "1 "]) assert.equal(staffMapEnabled({ [STAFF_MAP_ENV]: value }), false, `"${value}"`);
    assert.equal(staffMapEnabled({ [STAFF_MAP_ENV]: "1" }), true);
    for (const operator of [false, true]) for (const env of [{}, { [STAFF_MAP_ENV]: "1" }]) for (const previewCookie of [false, true]) {
      assert.equal(staffMapOn({ operator, env, previewCookie }), operator && (env[STAFF_MAP_ENV as keyof typeof env] === "1" || previewCookie), JSON.stringify({ operator, env, previewCookie }));
    }
  });

  await rule("나2) 꺼져 있으면 모든 길이 404(로그인 · 운영자 여부와 상관없이 같은 답) · 손님은 켜져 있어도 404", async () => {
    const off = deps({ env: {} });
    for (const who of [null, OPERATOR, GUEST]) {
      assert.equal((await scanHandler(who, { fixture: "office" }, null, off)).status, 404);
      assert.equal((await googleStartHandler(who, off)).status, 404);
      assert.equal((await googleCallbackHandler(who, { code: "x", state: "y" }, null, off)).status, 404);
    }
    const on = deps();
    assert.equal((await scanHandler(null, {}, null, on)).status, 401);
    assert.equal((await scanHandler(GUEST, {}, null, on)).status, 404);
    assert.equal((await googleStartHandler(GUEST, on)).status, 404);
    // 미리보기 쿠키는 합성 미리보기에서만 — 운영(synthetic=false)에서는 쿠키가 있어도 꺼짐
    assert.equal((await scanHandler(OPERATOR, {}, null, deps({ env: {}, previewCookie: async () => true }))).status, 404);
    // 시험 자료는 합성 미리보기에서만
    assert.equal((await scanHandler(OPERATOR, { fixture: "office" }, null, on)).status, 404);
    assert.equal((await scanHandler(OPERATOR, { fixture: "huge" }, null, deps({ synthetic: () => true }))).status, 404, "상한 시험 자료는 화면에 없다");
    const preview = await scanHandler(OPERATOR, { fixture: "office" }, null, deps({ env: {}, synthetic: () => true, previewCookie: async () => true }));
    assert.equal(preview.status, 200);
    // 시험 자료 훑기는 하루 상한을 쓰지 않는다(진짜 AI 비용이 없는 길) — 진짜 구글 훑기의 상한은 라5)
    const counted: string[] = [];
    const again = await scanHandler(OPERATOR, { fixture: "alerts" }, null, deps({ env: {}, synthetic: () => true, previewCookie: async () => true, admitScan: async (owner) => { counted.push(owner); return false; } }));
    assert.equal(again.status, 200);
    assert.deepEqual(counted, []);
  });

  await rule("나3) 화면 — 사람 탭은 꺼지면 그대로(입구 자리는 null) · 일 지도 화면은 404 · 운영 설정 · 미리보기 설정에 켜 두지 않았다", () => {
    const page = code(read("app/plan/people/page.tsx")), people = code(read("app/plan/people/People.tsx")), entry = code(read("app/plan/people/StaffMapEntry.tsx"));
    assert.match(page, /staff=\{await staffMapPageOn\(gate\.sees\)\}/, "문이 준 값(운영자 또는 모두에게 열기) + 스위치로만");
    assert.match(people, /function People\(\{ ideas = false, staff = false, learn = false, friends = false \}/, "넘겨받지 않으면 꺼짐");
    assert.match(people, /<StaffMapSlot on=\{staff\} \/>/);
    assert.match(entry, /export function StaffMapSlot\(\{ on \}: \{ on: boolean \}\) \{\s*return on \? <StaffMapEntry \/> : null;\s*\}/, "꺼져 있으면 아무것도 그리지 않는다");
    assert.match(people, /<Link href=\{talkAskHref\("staff"\)\} className=\{styles\.emptyButton\}>직원 연결<\/Link>/, "빈 상태 [직원 연결] 은 그대로");
    const workPage = code(read("app/plan/people/work-map/page.tsx"));
    assert.match(workPage, /if \(!\(await staffMapPageOn\(gate\.sees\)\)\) notFound\(\);/);
    assert.ok(!read("wrangler.jsonc").includes(STAFF_MAP_ENV), "운영 설정에 켜 두지 않는다(사장님 OK 뒤 따로)");
    assert.ok(!read("scripts/preview/env.sh").includes(STAFF_MAP_ENV), "미리보기는 쿠키로만 켠다(사람 탭 기본 화면 시험이 그대로 돈다)");
    const server = code(read("lib/staff-map/server.ts"));
    assert.match(server, /if \(!syntheticPreviewEnabled\(\)\) return false;/, "미리보기 쿠키는 합성 미리보기에서만 읽는다");
  });

  /* ── 다) AI 호출 상한 ── */
  await rule("다) 한 번 훑기의 AI 호출은 상한(aiCallsMax)을 넘지 않는다 — 파일 5,000 · 메일 2,000 에서도 · 대표 자료 읽기도 상한 안", async () => {
    const L = STAFF_MAP_LIMITS;
    assert.ok(L.clustersMax <= L.clustersPerCall * L.aiCallsMax, "묶음 상한이 호출 상한 안에 들어간다");
    let calls = 0;
    const source = fixtureSource("huge", NOW);
    const { map } = await scanWorkMap({ source, ai: async (request) => { calls++; return politeAi()(request); }, now: NOW });
    assert.ok(calls <= L.aiCallsMax && calls > 0, `AI ${calls}번`);
    assert.equal(map.ai.calls, calls);
    assert.equal(map.ai.cap, L.aiCallsMax);
    assert.ok(source.log.filter((row) => row.startsWith("read")).length <= L.clustersMax * L.samplesPerCluster, "대표 자료 읽기 상한");
    assert.ok(source.log.includes(`listFiles:${L.driveFilesMax}`) && source.log.includes(`listMail:${L.mailSentMax}:${L.mailInboxMax}`), "목록도 상한으로 묻는다");
    assert.ok(map.coverage.truncated, "다 못 읽었음을 지도에 적는다");
  });

  await rule("다2) 설정이 어긋나도(묶음이 호출 상한보다 많아도) 상한을 넘겨 부르지 않는다 — 남는 묶음은 코드가 이름을 짓는다 · 상한 덮개는 넘는 부름을 보내지 않는다", async () => {
    const limits: StaffMapLimits = { ...STAFF_MAP_LIMITS, clustersMax: 40, clustersPerCall: 2, aiCallsMax: 3 };
    let calls = 0;
    const { map } = await scanWorkMap({ source: fixtureSource("huge", NOW), ai: async (request) => { calls++; return politeAi()(request); }, now: NOW, limits });
    assert.ok(calls <= 3, `AI ${calls}번`);
    assert.ok(map.items.some((item) => item.namedBy === "code"), "상한 밖 묶음은 코드 이름");
    const guarded = budgetedAi(async () => ({ groups: [] }), 1);
    await guarded.call({ system: "", user: "", schema: {}, maxOutputTokens: 1 });
    await assert.rejects(guarded.call({ system: "", user: "", schema: {}, maxOutputTokens: 1 }), AiBudgetError);
    assert.equal(guarded.calls(), 1);
  });

  await rule("다3) AI 가 엉터리로 답하거나(빈 답 · 모양 틀림 · 개수 모자람 · 던짐) 꺼져 있어도 지도는 나온다 — 코드 이름 · 실패 수를 적는다", async () => {
    const answers: Array<StaffMapAi> = [async () => null, async () => ({ groups: "x" }), async () => ({ groups: [{ level: "unknown" }] }), async () => { throw new Error("boom"); }];
    for (const ai of answers) {
      const { map } = await scanWorkMap({ source: fixtureSource("office", NOW), ai, now: NOW });
      assert.ok(map.items.length > 0 && map.items.every((item) => item.namedBy === "code"));
      assert.ok(map.ai.failed > 0);
    }
    const { map } = await scanWorkMap({ source: fixtureSource("office", NOW), ai: null, now: NOW });
    assert.ok(map.items.length > 0 && map.ai.calls === 0 && map.ai.failed === 0);
  });

  await rule("다4) 한 번 부르는 글의 크기 · 비용 상한 — 지시문 · 묶음 설명 · 대표 자료 글자 상한 안, 한 번 훑기 비용 상한 400원 아래", async () => {
    const L = STAFF_MAP_LIMITS, log: StaffMapAiRequest[] = [];
    await scanWorkMap({ source: fixtureSource("huge", NOW), ai: politeAi(log), now: NOW });
    assert.ok(CLASSIFY_SYSTEM.length <= L.systemCharsMax);
    for (const request of log) {
      assert.ok(request.system.length <= L.systemCharsMax);
      assert.ok(request.user.length <= L.clustersPerCall * (L.clusterMetaChars + L.samplesPerCluster * (L.sampleChars + 60)) + 100, `글 ${request.user.length}자`);
      assert.equal(request.maxOutputTokens, L.aiOutputTokens);
    }
    const ceiling = staffMapCostCeiling();
    assert.ok(ceiling && ceiling.calls === L.aiCallsMax && ceiling.krw < 400, `상한 ${ceiling?.krw}원`);
  });

  /* ── 라) 읽기 전용 ── */
  await rule("라) 가짜 구글 서버로 훑기 — 요청은 모두 GET · 읽기 주소 표 안 · 상한 안 · 열쇠는 Authorization 머리글에만 · 지도에 열쇠가 없다", async () => {
    for (const fixture of ["office", "huge"] as const) {
      const google = await fakeGoogle(fixture);
      const source = googleSource(google.fetch, FAKE_TOKEN, { drive: true, gmail: true });
      const { map } = await scanWorkMap({ source, ai: politeAi(), now: NOW });
      assert.ok(google.seen.length > 0 && google.seen.length <= STAFF_MAP_LIMITS.requestsMax, `${fixture}: 요청 ${google.seen.length}번`);
      assert.equal(source.requests(), google.seen.length);
      for (const row of google.seen) {
        assert.equal(row.method, "GET", row.url);
        assert.ok(GOOGLE_READ_PATTERNS.some((pattern) => pattern.test(row.url)), `읽기 주소가 아니다: ${row.url.slice(0, 90)}`);
        assert.equal(row.auth, `Bearer ${FAKE_TOKEN}`);
        assert.ok(!row.url.includes(FAKE_TOKEN));
      }
      assert.ok(!JSON.stringify(map).includes(FAKE_TOKEN));
      assert.ok(map.items.length > 0, `${fixture}: 구글 모양으로 읽어도 일이 나온다`);
    }
  });

  await rule("라2) 읽기 요청기는 GET 읽기 주소 밖으로 나가지 않는다 — 보내기 · 지우기 · 라벨 · 내려받기 · 다른 곳 주소는 보내기 전에 막힌다 · 상한에서 멈춘다", async () => {
    const calls: string[] = [];
    const http = readOnlyFetch(async (url) => { calls.push(url); return new Response("{}", { status: 200 }); }, FAKE_TOKEN, 2);
    for (const url of [
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", "https://gmail.googleapis.com/gmail/v1/users/me/messages/abc/trash", "https://gmail.googleapis.com/gmail/v1/users/me/messages/abc/modify",
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/batchModify", "https://gmail.googleapis.com/gmail/v1/users/me/drafts", "https://gmail.googleapis.com/gmail/v1/users/me/settings/forwardingAddresses",
      "https://www.googleapis.com/drive/v3/files/abc?alt=media", "https://www.googleapis.com/drive/v3/files/abc/copy", "https://www.googleapis.com/drive/v3/files/abc/permissions", "https://www.googleapis.com/upload/drive/v3/files",
      "https://evil.example/drive/v3/files?q=x", "http://www.googleapis.com/drive/v3/files?q=x",
    ]) await assert.rejects(http.get(url), (error: unknown) => error instanceof GoogleReadError && error.code === "STAFF_READ_BLOCKED", url);
    assert.deepEqual(calls, [], "막힌 주소는 보내지도 않는다");
    await http.get("https://gmail.googleapis.com/gmail/v1/users/me/profile");
    await http.get("https://gmail.googleapis.com/gmail/v1/users/me/profile");
    await assert.rejects(http.get("https://gmail.googleapis.com/gmail/v1/users/me/profile"), (error: unknown) => error instanceof GoogleReadError && error.code === "STAFF_READ_BUDGET");
    assert.equal(calls.length, 2);
  });

  await rule("라3) 코드에 쓰기 · 보내기 · 지우기 길이 없다 — 읽기 연결은 다섯 가지뿐 · 구글로 POST 는 열쇠 교환 · 돌려주기(oauth2) 둘만 · 운영 DB 를 쓰지 않는다", () => {
    const dir = join(ROOT, "lib/staff-map");
    for (const name of readdirSync(dir)) {
      const src = code(read(`lib/staff-map/${name}`));
      assert.ok(!/method:\s*["'](?:POST|PUT|PATCH|DELETE)["']/i.test(src), `${name}: 쓰는 요청`);
      assert.ok(!/\/(?:send|trash|untrash|modify|batchModify|batchDelete|import|insert|drafts|copy|permissions|watch)\b/.test(src.replace(/GOOGLE_READ_PATTERNS[\s\S]*?\];/, "")), `${name}: 쓰기 · 보내기 주소`);
      assert.ok(!/supabase|getServerSupabase|\.from\(["']/.test(src), `${name}: 운영 DB`);
    }
    const types = code(read("lib/staff-map/types.ts"));
    const methods = [...(types.match(/export interface WorkSource \{([\s\S]*?)\n\}/)?.[1] ?? "").matchAll(/^\s*(\w+)\(/gm)].map((m) => m[1]);
    assert.deepEqual(methods, [...WORK_SOURCE_METHODS], "읽기 연결의 메서드는 다섯 가지뿐");
    const fixture = fixtureSource("office", NOW) as unknown as Record<string, unknown>;
    assert.deepEqual(Object.keys(fixture).filter((key) => typeof fixture[key] === "function").sort(), [...WORK_SOURCE_METHODS].sort());
    const google = googleSource(async () => new Response("{}"), FAKE_TOKEN, { drive: true, gmail: true }) as unknown as Record<string, unknown>;
    assert.deepEqual(Object.keys(google).filter((key) => typeof google[key] === "function").sort(), [...WORK_SOURCE_METHODS, "requests", "stopped"].sort());
    const grant = code(read("lib/staff-map/google-grant.ts"));
    assert.match(grant, /token: "https:\/\/oauth2\.googleapis\.com\/token"/);
    assert.match(grant, /revoke: "https:\/\/oauth2\.googleapis\.com\/revoke"/);
  });

  await rule("라4) 받는 권한은 읽기 둘뿐 — 쓰기 · 보내기 · 전체 권한이 하나라도 섞이면 받지 않고 바로 돌려준다 · 갱신 열쇠도 받지 않는다", async () => {
    assert.deepEqual([...STAFF_GOOGLE_SCOPES], ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/gmail.readonly"]);
    assert.deepEqual(grantedScopes(STAFF_GOOGLE_SCOPES.join(" ")), { drive: true, gmail: true });
    assert.deepEqual(grantedScopes(STAFF_GOOGLE_SCOPES[0]), { drive: true, gmail: false }, "하나만 허락해도 그것만 읽는다");
    for (const extra of ["https://mail.google.com/", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/drive", "https://www.googleapis.com/auth/drive.file", "openid"]) {
      assert.equal(grantedScopes(`${STAFF_GOOGLE_SCOPES.join(" ")} ${extra}`), null, extra);
    }
    assert.equal(grantedScopes(""), null);
    const ring = await ephemeralKeyRing(), client = { clientId: "test-client-id", clientSecret: "test-client-secret" }, callback = "https://oneulstart.com/api/people/work-map/google/callback";
    const started = await startGoogleGrant({ ring, ownerHash: OPERATOR.ownerHash, client, callback, now: NOW });
    const url = new URL(started.url);
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("scope"), STAFF_GOOGLE_SCOPES.join(" "));
    assert.equal(url.searchParams.get("access_type"), "online", "갱신 열쇠를 묻지 않는다");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(!started.url.includes("test-client-secret"));
    for (const bad of [{ scope: `${STAFF_GOOGLE_SCOPES.join(" ")} https://www.googleapis.com/auth/gmail.send` }, { refresh: true }]) {
      const google = await fakeGoogle("office", bad);
      const done = await finishGoogleGrant({ ring, ownerHash: OPERATOR.ownerHash, client, callback, fetch: google.fetch, now: NOW, query: { code: "fake-code", state: url.searchParams.get("state") }, cookie: started.cookie });
      assert.deepEqual(done, { ok: false, code: "STAFF_SCOPE" }, JSON.stringify(bad));
      assert.ok(google.seen.some((row) => row.url === "https://oauth2.googleapis.com/revoke" && row.method === "POST"), "받은 열쇠를 돌려준다");
    }
    // 다른 계정 · 다른 state · 10분 지난 쪽지는 받지 않는다
    const google = await fakeGoogle("office");
    const state = url.searchParams.get("state");
    assert.equal((await finishGoogleGrant({ ring, ownerHash: GUEST.ownerHash, client, callback, fetch: google.fetch, now: NOW, query: { code: "c", state }, cookie: started.cookie }) as { code: string }).code, "STAFF_STATE");
    assert.equal((await finishGoogleGrant({ ring, ownerHash: OPERATOR.ownerHash, client, callback, fetch: google.fetch, now: NOW, query: { code: "c", state: "x".repeat(43) }, cookie: started.cookie }) as { code: string }).code, "STAFF_STATE");
    assert.equal((await finishGoogleGrant({ ring, ownerHash: OPERATOR.ownerHash, client, callback, fetch: google.fetch, now: new Date(NOW.getTime() + STAFF_COOKIE_TTL_MS + 1), query: { code: "c", state }, cookie: started.cookie }) as { code: string }).code, "STAFF_STATE");
    assert.equal(google.seen.length, 0, "쪽지가 안 맞으면 구글에 묻지도 않는다");
  });

  await rule("라5) 연결부터 훑기까지 — 허락 화면 → 돌아온 길(훑기 표 쿠키) → 훑기 → 지도 · 열쇠를 돌려주고 표를 지운다(실패해도)", async () => {
    const ring = await ephemeralKeyRing();
    const google = await fakeGoogle("office");
    const d = deps({ keyRing: async () => ring, fetch: google.fetch });
    const start = await googleStartHandler(OPERATOR, d);
    assert.equal(start.status, 303);
    assert.ok(start.redirect?.startsWith("https://accounts.google.com/") && start.cookie);
    const state = new URL(start.redirect!).searchParams.get("state");
    const back = await googleCallbackHandler(OPERATOR, { code: "fake-code", state }, start.cookie, d);
    assert.equal(back.redirect, "/plan/people/work-map?granted=1");
    assert.ok(back.grantCookie && !back.grantCookie.includes(FAKE_TOKEN), "열쇠는 봉인되어 있다");
    const scanned = await scanHandler(OPERATOR, {}, back.grantCookie, d);
    assert.equal(scanned.status, 200, JSON.stringify(scanned.body).slice(0, 200));
    assert.equal(scanned.clearGrant, true);
    assert.ok(google.seen.filter((row) => row.url === "https://oauth2.googleapis.com/revoke").length === 1, "훑은 뒤 한 번 돌려준다");
    assert.ok(!JSON.stringify(scanned.body).includes(FAKE_TOKEN));
    // 다른 계정의 표는 열리지 않는다
    assert.equal((await scanHandler({ ...OPERATOR, ownerHash: "someone-else" }, {}, back.grantCookie, d)).status, 409);
    // 표 없이 훑으면 409 · 클라이언트가 없으면 '준비 중'
    assert.equal((await scanHandler(OPERATOR, {}, null, d)).status, 409);
    assert.equal((await googleStartHandler(OPERATOR, deps({ env: { [STAFF_MAP_ENV]: "1" } }))).redirect, "/plan/people/work-map?error=STAFF_GOOGLE_NOT_READY");
    // 실패해도 돌려준다 — 드라이브 목록이 500, AI 가 던져도
    const broken = await fakeGoogle("office", { listFail: true });
    const d2 = deps({ keyRing: async () => ring, fetch: broken.fetch, ai: () => async () => { throw new Error("boom"); } });
    const s2 = await googleStartHandler(OPERATOR, d2);
    const b2 = await googleCallbackHandler(OPERATOR, { code: "fake-code", state: new URL(s2.redirect!).searchParams.get("state") }, s2.cookie, d2);
    const r2 = await scanHandler(OPERATOR, {}, b2.grantCookie, d2);
    assert.ok(r2.clearGrant);
    assert.ok(broken.seen.some((row) => row.url === "https://oauth2.googleapis.com/revoke"), "실패해도 돌려준다");
    // 하루 상한
    const s3 = await googleStartHandler(OPERATOR, d);
    const b3 = await googleCallbackHandler(OPERATOR, { code: "fake-code", state: new URL(s3.redirect!).searchParams.get("state") }, s3.cookie, d);
    assert.equal((await scanHandler(OPERATOR, {}, b3.grantCookie, deps({ keyRing: async () => ring, fetch: google.fetch, admitScan: async () => false }))).status, 429);
  });

  await rule("라6) 길 파일 — 훑기는 POST · 다른 사이트 막음 · 표 쿠키는 훑기 주소에만(Strict) · 진행 쪽지는 돌아오는 길에만 · 서버는 지도를 저장하지 않는다", () => {
    const scan = code(read("app/api/people/work-map/scan/route.ts")), start = code(read("app/api/people/work-map/google/route.ts")), callback = code(read("app/api/people/work-map/google/callback/route.ts"));
    assert.match(scan, /export async function POST/);
    assert.ok(!/export async function GET/.test(scan));
    assert.match(scan, /crossSiteBlocked\(request\)/);
    assert.match(start, /sec-fetch-site/);
    assert.match(callback, /clearStaffPendingCookie\(\)/);
    const server = code(read("lib/staff-map/server.ts"));
    assert.match(server, /sameSite: "strict" as const, path: "\/api\/people\/work-map\/scan"/);
    assert.match(server, /sameSite: "lax" as const, path: "\/api\/people\/work-map\/google\/callback"/);
    for (const src of [scan, start, callback]) assert.ok(!/supabase|insert|upsert/.test(src));
    // 훑기는 AI 에 닿는 길 — AI 국외 이전 동의 표의 '막는 길'(동의 전에는 서버가 AI 를 부르지 않는다) · 구글 오가는 길은 AI 없음
    assert.ok(aiConsentRoute("/api/people/work-map/scan", "POST"), "훑기 길이 동의 표에 없다");
    assert.ok(!aiConsentRoute("/api/people/work-map/google", "GET") && !aiConsentRoute("/api/people/work-map/google/callback", "GET"));
  });

  /* ── 마) 개수 · 주기는 코드가 ── */
  await rule("마) 주기 · 다음 날 — 매주 월요일 · 매달 25일 무렵 · 매일 · 가끔 · 다음 날은 오늘 이후", () => {
    const day = (iso: string) => kstDayNumber(iso);
    const mondays = Array.from({ length: 8 }, (_, i) => new Date(Date.UTC(2026, 9, 5 + i * 7, 1)).toISOString()); // 2026-10-05 월요일부터
    const weekly = cadenceOf(uniqueDays(mondays));
    assert.deepEqual([weekly.kind, weekly.weekday], ["weekly", 1]);
    const next = nextDay(weekly, uniqueDays(mondays).at(-1)!, day("2026-12-07T01:00:00Z"));
    assert.ok(next !== null && next >= day("2026-12-07T01:00:00Z") && new Date(next * 86_400_000).getUTCDay() === 1);
    const monthly = cadenceOf(uniqueDays(["2026-09-25T01:00:00Z", "2026-10-25T01:00:00Z", "2026-11-25T01:00:00Z"]));
    assert.deepEqual([monthly.kind, monthly.dayOfMonth], ["monthly", 25]);
    assert.equal(cadenceOf(uniqueDays(Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i, 1)).toISOString()))).kind, "daily");
    const odd = cadenceOf(uniqueDays(["2026-09-01T01:00:00Z", "2026-09-04T01:00:00Z", "2026-09-30T01:00:00Z", "2026-10-02T01:00:00Z", "2026-11-20T01:00:00Z"]));
    assert.equal(odd.kind, "irregular");
    assert.equal(nextDay(odd, day("2026-11-20T01:00:00Z"), day("2026-12-07T01:00:00Z")), null, "가끔은 다음 날을 지어내지 않는다");
  });

  await rule("마2) 사무실 자료 — 매주 월요일 발주(시트 + 보낸 메일 · 바깥 회사 3곳) · 매달 매출 정리 · 가끔 견적(개인 8명) · 되풀이 아닌 계약서 · 스크린샷은 일이 아니다", async () => {
    const { map } = await scanWorkMap({ source: fixtureSource("office", NOW), ai: politeAi(), now: NOW });
    const order = map.items.find((item) => item.cadence.kind === "weekly" && item.cadence.weekday === 1);
    assert.ok(order, "매주 월요일 일");
    assert.ok(order.evidence.some((row) => row.kind === "sheet") && order.evidence.some((row) => row.kind === "mail_sent"));
    assert.deepEqual(order.people, [{ kind: "company", count: 3 }]);
    assert.ok(order.nextOn && order.nextOn >= "2026-12-07");
    assert.ok(map.items.some((item) => item.cadence.kind === "monthly" && item.evidence.some((row) => row.kind === "sheet")), "매달 일");
    const quote = map.items.find((item) => item.people.some((row) => row.kind === "person" && row.count === 8));
    assert.ok(quote && quote.cadence.kind === "irregular" && quote.nextOn === null, "가끔 견적");
    assert.ok(map.items.length <= 5, `일 ${map.items.length}개 — 계약서 · 스크린샷 · 제목 없는 시트는 일이 아니다`);
    assert.deepEqual(map.signals.map((s) => [s.kind, s.service]), [["unread", "shop-market.example"], ["billing", "cloud-host.example"]]);
    assert.ok(map.gaps.some((gap) => gap.kind === "unread_elsewhere" && gap.service === "shop-market.example"));
  });

  await rule("마3) 대신 할 수 있는 정도의 코드 상한 — 밖으로 보내거나(보낸 메일이 근거) 돈이 오가면 '초안'까지 · AI 가 일이 아니라고 하면 뺀다", async () => {
    assert.equal(capLevel("full", { money: false, outward: false, mailSent: true }), "draft");
    assert.equal(capLevel("full", { money: true, outward: false, mailSent: false }), "draft");
    assert.equal(capLevel("full", { money: false, outward: true, mailSent: false }), "draft");
    assert.equal(capLevel("full", { money: false, outward: false, mailSent: false }), "full");
    assert.equal(capLevel("human", { money: true, outward: true, mailSent: true }), "human");
    const { map } = await scanWorkMap({ source: fixtureSource("office", NOW), ai: politeAi([], (i) => (i === 0 ? { noise: true } : {})), now: NOW });
    assert.equal(map.ai.dropped, 1);
    for (const item of map.items) if (item.evidence.some((row) => row.kind === "mail_sent")) assert.notEqual(item.delegate.level, "full", item.name);
  });

  /* ── 바) 알림 9할 메일함 ── */
  await rule("바) 알림 9할 메일함 — 알림은 신호로만(결제 · 크레딧 · 읽지 않은 메시지) · 지도 재료가 아니다 · AI 를 거의 부르지 않는다", async () => {
    let calls = 0;
    const { map } = await scanWorkMap({ source: fixtureSource("alerts", NOW), ai: async (request) => { calls++; return politeAi()(request); }, now: NOW });
    assert.ok(map.items.length <= 1, `일 ${map.items.length}개`);
    assert.ok(calls <= 1, `AI ${calls}번`);
    const c = map.coverage;
    assert.equal(c.mailSent, 1);
    assert.ok(c.mailAuto / (c.mailAuto + c.mailHuman) >= 0.85, `알림 몫 ${c.mailAuto}/${c.mailAuto + c.mailHuman}`);
    const kinds = new Set(map.signals.map((s) => s.kind));
    for (const kind of ["unread", "credit", "billing"] as const) assert.ok(kinds.has(kind), `신호 ${kind}`);
    assert.ok(map.signals.some((s) => s.kind === "unread" && s.service === "sns-app.example"));
    assert.ok(map.signals.some((s) => s.kind === "credit" && s.service === "ai-api.example" && s.cadence.kind === "weekly"));
    assert.ok(!map.signals.some((s) => s.service === "portal.example"), "개인정보 이용내역 · 소식지는 신호가 아니다");
  });

  await rule("바2) 알림 9할 메일함의 빈 상태 — '지도가 비었다'가 아니라 어디를 더 연결하면 채워지는지(다른 곳의 읽지 않은 메시지 · 보낸 메일 적음 · 드라이브 적음 · 알림 몫)", async () => {
    const { map } = await scanWorkMap({ source: fixtureSource("alerts", NOW), ai: politeAi(), now: NOW });
    const gaps = map.gaps.map((gap) => gap.kind);
    for (const kind of ["unread_elsewhere", "mail_sent_low", "drive_low", "auto_heavy"] as const) assert.ok(gaps.includes(kind), `빈 곳 ${kind}`);
    assert.deepEqual(map.gaps.find((gap) => gap.kind === "mail_sent_low"), { kind: "mail_sent_low", count: 1, service: null });
    for (const kind of GAP_KINDS) { const text = GAP_TEXT[kind]({ kind, count: 3, service: "market.example" }); assert.ok(text.title && text.line, kind); }
    assert.match(GAP_TEXT.unread_elsewhere({ kind: "unread_elsewhere", count: 3, service: "market.example" }).line, /연결/);
    const view = code(read("app/plan/people/work-map/WorkMap.tsx"));
    assert.match(view, /if \(!map\.items\.length\) return <>[\s\S]*?data-work-map-empty=""[\s\S]*?\{gaps\}\{signals\}/, "빈 지도면 빈 곳 안내를 먼저");
  });

  await rule("바3) 메일 거름 — 자동 발송 표시(목록 해지 · 대량 · 자동 제출 · 기계 주소 · 구글 분류)가 하나라도 있으면 알림, 보낸 편지함은 보낸 메일, 나머지는 사람이 쓴 것", async () => {
    const src = fixtureSource("alerts", NOW);
    const { mails } = await src.listMail("2000-01-01T00:00:00.000Z", { sentMax: 1e6, inboxMax: 1e6 });
    const classes = mails.map(mailClass);
    assert.equal(classes.filter((k) => k === "sent").length, 1);
    assert.equal(classes.filter((k) => k === "human").length, 14);
    for (const mail of mails) if (mailClass(mail) === "auto") assert.ok(autoMarks(mail).length > 0);
    const base = { id: "x", threadId: "x", at: NOW.toISOString(), subject: "견적 문의", from: { address: "kim@personal.example", name: "김" }, to: [], sent: false, labels: ["INBOX"], listUnsubscribe: false, precedence: null, autoSubmitted: null, hasAttachment: false } satisfies SourceMail;
    assert.equal(mailClass(base), "human");
    assert.equal(mailClass({ ...base, from: { address: "no-reply@shop.example", name: "" } }), "auto");
    assert.equal(mailClass({ ...base, from: { address: "notifications+abc@sns.example", name: "" } }), "auto");
    assert.equal(mailClass({ ...base, precedence: "bulk" }), "auto");
    assert.equal(mailClass({ ...base, autoSubmitted: "auto-generated" }), "auto");
    assert.equal(mailClass({ ...base, autoSubmitted: "no" }), "human");
    assert.equal(mailClass({ ...base, listUnsubscribe: true }), "auto");
    assert.equal(mailClass({ ...base, labels: ["INBOX", "CATEGORY_PROMOTIONS"] }), "auto");
    assert.equal(mailClass({ ...base, from: { address: "info@small-vendor.example", name: "" } }), "human", "info@ 은 작은 거래처의 사람 주소일 수 있다");
    assert.equal(mailClass({ ...base, labels: ["SENT"] }), "sent");
  });

  /* ── 화면 ── */
  await rule("사) 화면 — 일 지도는 틀 부품만 · 들어가는 동안 같은 머리 · 지도는 이 기기에만(서버 저장 없음) · [구글 연결]은 맨 위 창에서", () => {
    assert.ok(existsSync(join(ROOT, "app/plan/people/work-map/loading.tsx")));
    assert.match(read("scripts/frame-vocabulary.test.ts"), /app\/plan\/people\/work-map\/work-map\.module\.css/);
    const view = code(read("app/plan/people/work-map/WorkMap.tsx"));
    assert.match(view, /leavePhoneFrame\("\/api\/people\/work-map\/google"\)/);
    assert.match(view, /saveWorkMap\(window\.localStorage, body\.map\)/);
    assert.ok(!/fixtures"/.test(view), "화면이 시험 자료 파일을 불러오지 않는다(내용이 화면 묶음에 실리지 않게)");
    assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("staff-map"\)/);
  });

  if (failures.length) { console.log(`\nstaff-map: ${failures.length} FAIL`); process.exitCode = 1; }
  else console.log("staff-map: ok");
})();
