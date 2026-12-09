import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOGS } from "../lib/i18n";
import { ko } from "../lib/i18n/messages/ko";
import { APPLY_DAILY_DEFAULT, applyDaily, applyRequestEnabled } from "../lib/apply/config";
import { APPLY_BANNED_WORDS, APPLY_CARD_LINE, APPLY_FAILURE_LINES, APPLY_SAY, APPLY_SMS_TEXT, APPLY_TITLE, applyMail } from "../lib/apply/copy";
import { applyHistory, cleanApplyCard } from "../lib/apply/card";
import { APPLY_NEXT, APPLY_STATES, checkApply, cleanPhone, isCardId, privateValue } from "../lib/apply/domain";
import { APPLY_BASIS_TOTAL, APPLY_CONSENTS, APPLY_FIELDS, APPLY_KINDS, APPLY_OFFICES, chatFieldsFor, fieldsFor, OFFICE_UNDECIDED, requiredFor, type ApplyKind } from "../lib/apply/fields";
import { adminMemoApply, adminMoveApply, mineApply, submitApply, type ApplyDeps } from "../lib/apply/service";
import { memoryApplyStore } from "../lib/apply/store";
import { APPLY_TOOL } from "../lib/apply/tool";
import { evaluateMigrations, MIGRATION_CHECKS } from "../lib/schema-readiness";
import { TALK_TOOLS, type TalkToolContext } from "../lib/talk/tools";
import { talkSystemPrompt } from "../lib/talk/prompt";
import { cleanTalkMessages, talkHistory } from "../lib/talk/storage";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 신청(사무실 계약 신청 · 세무사 상담 신청 — lib/apply) — 저장소는 메모리, 알림은 가짜, 실제 AI · 문자 0.
 *   1) 칸 표 한 곳: 화면 · 관리자 화면 · 검증 · 대화 도구가 lib/apply/fields.ts 에서 읽는다 · 칸마다 다섯 언어 글 · 근거 수는 조사 업체 수 안
 *   2) 필수 칸 검증: 표의 필수 칸이 빠지면 그 칸만 '필수'로 막힌다 · 고르는 칸은 표의 값만 · 시작일은 오늘~1년
 *   3) 동의: 개인정보 수집 · 이용 / 업체 · 세무사 제공 — 하나라도 없으면 저장도 알림도 없다
 *   4) 금지 칸 · 낱말: 주민등록번호 · 홈택스 / 인증서 비밀번호 · 계좌 · 카드 · 신분증 칸이 없다 · 그런 값은 어느 칸에서도 거절 · 소개 대가 · 할인 · 광고 말이 글 어디에도 없다(세무사법 제2조의2)
 *   5) 꺼짐 = 변화 없음: 도구 목록 · 지침 · 라우트(404) · 관리자 화면 · 상태 점검이 지금과 같다
 *   6) 기록 · 문자 · 메일에 이름 · 전화 · 이메일 없음 — 알림은 (종류, 번호)만 · 운영자 문자는 같은 보내기 길에서 고정 문구
 *   7) 하루 신청 수 한도(계정당, 기본 5 · 한국 날짜) · 8) 같은 카드 두 번 = 한 건(알림 한 번) · 9) 휴대폰 번호 꼴
 *  10) 상태 옮기기는 운영자만: 손님 길에는 상태를 바꾸는 길이 없다 · 관리자 길은 관리자 세션 먼저 · 표의 다음 상태로만 · 본 상태일 때만
 *  11) 카드 · 기록: 카드에 이름 · 전화가 끼지 않는다 · AI 에게 다시 가는 줄에 값이 없다 · 도구는 손님이 말하지 않은 글 값을 버린다
 *  12) 공유 파일: 탈퇴 때 지움 · 스위치 표 on(처리방침 줄과 함께) · 새 표는 마이그레이션 파일만(RLS · 서비스 열쇠 · 유일 제약)
 */
const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`  ✓ ${name}`); } catch (error) { failures.push(name); console.error(`  ✗ ${name}\n    ${error instanceof Error ? error.message : String(error)}`); }
}

const NOW = new Date("2026-12-09T03:00:00Z"); // 한국 12월 9일 낮 12시
const OWNER = "owner-hash-a";
const NAME = "김하늘", PHONE = "010-2345-6789", EMAIL = "sky@example.com";
const OFFICE_VALUES = { name: NAME, phone: PHONE, bizType: "personal", industry: "온라인 쇼핑몰", region: "서울 마포구", officePick: APPLY_OFFICES[0]!.id, term: "m12", startDate: "2026-12-15", email: EMAIL };
const TAX_VALUES = { name: NAME, phone: PHONE, bizType: "planned", industry: "카페", region: "부산 해운대구", want: "bookkeeping", sales: "unknown", staff: "none" };
const VALUES: Record<ApplyKind, Record<string, string>> = { office: OFFICE_VALUES, tax: TAX_VALUES };
const BOTH = { privacy: true, provide: true };

function world(options: { daily?: number; clock?: { now: Date } } = {}) {
  const store = memoryApplyStore();
  const notified: unknown[][] = [];
  const clock = options.clock ?? { now: NOW };
  let n = 0;
  const deps: ApplyDeps = { store, now: () => clock.now, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, daily: options.daily ?? APPLY_DAILY_DEFAULT, notify: async (...args) => { notified.push(args); } };
  return { deps, store, notified, clock };
}
const submit = (deps: ApplyDeps, card: string, kind: ApplyKind = "office", extra: Record<string, unknown> = {}) => submitApply(deps, OWNER, { card, kind, values: VALUES[kind], consents: BOTH, ...extra });

async function main() {
  await rule("1) 칸 표 한 곳 — 칸마다 다섯 언어 글 · 근거 수 · 화면 · 관리자 · 도구가 표에서 읽는다", () => {
    const ids = APPLY_FIELDS.map((field) => field.id);
    assert.equal(new Set(ids).size, ids.length, "칸 id 가 겹치지 않는다");
    for (const field of APPLY_FIELDS) {
      assert.ok(field.kinds.length > 0 && field.required.every((kind) => field.kinds.includes(kind)), `${field.id}: 필수는 그 칸이 나오는 갈래 안`);
      for (const kind of field.kinds) { const basis = field.basis[kind]; assert.ok(basis !== undefined && basis >= 1 && basis <= APPLY_BASIS_TOTAL[kind], `${field.id}: ${kind} 근거 업체 수(1~${APPLY_BASIS_TOTAL[kind]})`); }
      for (const [locale, catalog] of Object.entries(CATALOGS)) {
        assert.ok((catalog as Record<string, string>)[`apply.f.${field.id}`], `${locale}: apply.f.${field.id} 글`);
        for (const option of field.options ?? []) {
          if (field.names === "offices" && option !== OFFICE_UNDECIDED) continue; // 사무실 이름은 lib/agent/offices.ts 그대로
          assert.ok((catalog as Record<string, string>)[`apply.o.${field.id}.${option}`], `${locale}: apply.o.${field.id}.${option} 글`);
        }
      }
    }
    for (const consent of APPLY_CONSENTS) for (const [locale, catalog] of Object.entries(CATALOGS)) assert.ok((catalog as Record<string, string>)[`apply.consent.${consent}`], `${locale}: 동의 글 ${consent}`);
    // 사무실 칸에는 한국 사무실만(해외 주소 · 법인 설립 대행 없음)
    assert.ok(APPLY_OFFICES.length >= 5 && APPLY_OFFICES.every((office) => office.name));
    // 화면 · 관리자 화면 · 도구가 표를 읽는다(칸 이름 목록을 따로 적지 않는다)
    const sheet = read("app/plan/talk/TalkApply.tsx"), admin = read("app/admin/apply/AdminApply.tsx");
    assert.match(sheet, /from "..\/..\/..\/lib\/apply\/fields"/); assert.match(sheet, /fieldsFor\(/);
    assert.match(admin, /from "..\/..\/..\/lib\/apply\/fields"/); assert.match(admin, /fieldsFor\(/);
    for (const file of [sheet, admin]) for (const id of ids) assert.doesNotMatch(file, new RegExp(`["'\`]${id}["'\`]`), `화면 파일에 칸 이름 ${id} 를 직접 적지 않는다`);
    const props = Object.keys((APPLY_TOOL.input_schema as { properties: Record<string, unknown> }).properties).sort();
    const chat = [...new Set(APPLY_KINDS.flatMap((kind) => chatFieldsFor(kind).map((field) => field.id)))];
    assert.deepEqual(props, ["kind", ...chat].sort(), "도구 입력 = 표의 대화 칸 + kind");
    for (const id of ["name", "phone", "email"]) assert.ok(!props.includes(id), `도구는 ${id} 를 받지 않는다`);
  });

  await rule("2) 필수 칸 검증 — 빠진 필수 칸만 막히고, 고르는 칸은 표의 값만, 시작일은 오늘~1년", () => {
    for (const kind of APPLY_KINDS) {
      const empty = checkApply(kind, {}, BOTH, NOW);
      assert.ok(!empty.ok && empty.code === "fields");
      assert.deepEqual(Object.keys((empty as { fields: Record<string, string> }).fields).sort(), [...requiredFor(kind)].sort(), `${kind}: 필수 칸 = 표`);
      assert.ok(Object.values((empty as { fields: Record<string, string> }).fields).every((why) => why === "required"));
      const full = checkApply(kind, VALUES[kind], BOTH, NOW);
      assert.ok(full.ok, `${kind}: 다 채우면 통과`);
      // 표에 없는 칸은 버린다
      const extra = checkApply(kind, { ...VALUES[kind], rrn: "x", password: "y" }, BOTH, NOW);
      assert.ok(extra.ok && !("rrn" in extra.values) && !("password" in extra.values));
      // 다른 갈래 칸도 버린다
      assert.ok(full.ok && Object.keys(full.values).every((id) => fieldsFor(kind).some((field) => field.id === id)));
    }
    const bad = checkApply("tax", { ...TAX_VALUES, want: "anything" }, BOTH, NOW);
    assert.ok(!bad.ok && bad.code === "fields" && bad.fields.want === "option");
    for (const date of ["2026-12-08", "2028-01-01", "2026-13-01", "2026-02-30", "내일"]) {
      const out = checkApply("office", { ...OFFICE_VALUES, startDate: date }, BOTH, NOW);
      assert.ok(!out.ok && out.code === "fields" && out.fields.startDate === "date", `시작일 ${date} 거절`);
    }
    assert.ok(checkApply("office", { ...OFFICE_VALUES, startDate: "2026-12-09" }, BOTH, NOW).ok, "오늘 시작은 된다");
    const mail = checkApply("office", { ...OFFICE_VALUES, email: "not-mail" }, BOTH, NOW);
    assert.ok(!mail.ok && mail.code === "fields" && mail.fields.email === "email");
    assert.ok(!checkApply("other", OFFICE_VALUES, BOTH, NOW).ok);
    // 세무사 갈래의 모를 수 있는 칸에는 '모름'
    for (const id of ["taxType", "sales", "staff", "situation"]) assert.ok(fieldsFor("tax").find((field) => field.id === id)?.options?.includes("unknown"), `${id}: 모름`);
  });

  await rule("3) 동의 둘 다 없으면 저장 · 알림 없음", async () => {
    for (const consents of [{}, { privacy: true }, { provide: true }, { privacy: "yes", provide: true }]) {
      const { deps, store, notified } = world();
      const out = await submitApply(deps, OWNER, { card: "card-consent-1", kind: "office", values: OFFICE_VALUES, consents });
      assert.ok(!out.ok && out.error === "consent", JSON.stringify(consents));
      assert.equal(await store.countSince(OWNER, "2000-01-01T00:00:00Z"), 0);
      assert.equal(notified.length, 0);
    }
    const sheet = read("app/plan/talk/TalkApply.tsx");
    assert.equal((sheet.match(/type="checkbox"/g) ?? []).length, 1, "동의 체크 상자는 표(APPLY_CONSENTS)를 돌며 하나씩 — 따로 체크");
    assert.match(sheet, /APPLY_CONSENTS\.map/);
  });

  await rule("4) 금지 칸 · 금지 값 · 금지 낱말(세무사법 제2조의2 · 광고 말)", () => {
    const FORBIDDEN = /주민|resident|rrn|비밀번호|password|passwd|계좌|account|카드|card|홈택스|hometax|공동인증|공인인증|certificate|신분증|id_?photo|idcard/i;
    for (const field of APPLY_FIELDS) {
      assert.doesNotMatch(field.id, FORBIDDEN, `칸 id ${field.id}`);
      assert.doesNotMatch(ko[`apply.f.${field.id}` as keyof typeof ko] ?? "", FORBIDDEN, `칸 이름 ${field.id}`);
      assert.notEqual(field.type, "file" as never, "파일(신분증 사진) 칸 없음");
    }
    for (const text of ["주민번호 900101-1234567 이에요", "카드 4111 1111 1111 1111", "비밀번호는 abcd1234", "계좌 110-123-456789", "홈택스 비밀번호 hello12", "공동인증서 암호 qwer"]) {
      assert.ok(privateValue(text), `비밀 값: ${text}`);
      const out = checkApply("tax", { ...TAX_VALUES, memo: text }, BOTH, NOW);
      assert.ok(!out.ok && out.code === "fields" && out.fields.memo === "private", `하고 싶은 말 칸도 거절: ${text}`);
      const ind = checkApply("tax", { ...TAX_VALUES, industry: text }, BOTH, NOW);
      assert.ok(!ind.ok && ind.code === "fields" && ind.fields.industry === "private");
    }
    assert.ok(!privateValue("월 매출 300만 원, 직원 2명이에요"), "보통 사업 이야기는 막지 않는다");
    // 화면 글(ko · 다른 언어) · 서버 글 · 도구 설명에 소개 대가 · 할인 · 광고 말이 없다
    const koTexts = Object.entries(ko).filter(([key]) => key.startsWith("apply.")).map(([, value]) => value);
    assert.ok(koTexts.length > 40, "apply.* 글이 있다");
    const serverTexts = [...Object.values(APPLY_FAILURE_LINES), ...Object.values(APPLY_SAY), ...Object.values(APPLY_CARD_LINE), ...Object.values(APPLY_TITLE), ...Object.values(APPLY_SMS_TEXT), ...applyMail("tax", "x").lines, applyMail("tax", "x").subject];
    for (const text of [...koTexts, ...serverTexts, APPLY_TOOL.description, APPLY_TOOL.when]) assert.doesNotMatch(text, APPLY_BANNED_WORDS, `금지 낱말: ${text}`);
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      if (locale === "ko") continue;
      for (const [key, value] of Object.entries(catalog as Record<string, string>)) if (key.startsWith("apply.")) assert.doesNotMatch(value, /\b(fee|fees|commission|referral|discount|partner(ed)?|recommend(ed)?|best|top ?1|no\.? ?1)\b|手数料|紹介料|割引|提携|おすすめ|佣金|手续费|折扣|合作伙伴|推荐|hoa hồng|phí giới thiệu|giảm giá|đối tác|đề xuất/i, `${locale} ${key}: ${value}`);
    }
    for (const text of [APPLY_TOOL.description]) assert.doesNotMatch(text, /\bfee|commission|discount|partner|recommend/i);
    // 세무사 갈래 안내 — 손님이 고르기 전에는 연락처를 세무사에게 넘기지 않는다 · 연결 요금 없음
    assert.ok(koTexts.some((text) => text.includes("손님이 고르기 전에는 연락처를 세무사에게 넘기지 않아요")), "세무사 안내 한 줄");
    assert.ok(read("app/plan/talk/TalkApply.tsx").includes("apply.tax.guard"), "시트가 그 줄을 보인다");
  });

  await rule("5) 꺼짐 = 변화 없음 — 도구 목록 · 지침 · 라우트 404 · 관리자 화면 · 상태 점검", async () => {
    assert.equal(applyRequestEnabled({}), false); assert.equal(applyRequestEnabled({ APPLY_REQUEST_ENABLED: "0" }), false); assert.equal(applyRequestEnabled({ APPLY_REQUEST_ENABLED: "1" }), true);
    const { applyTalkTools, applyDeps } = await import("../lib/apply/server");
    assert.equal(applyTalkTools({}), null, "꺼지면 도구 없음");
    assert.equal(applyDeps({}), null);
    // 꺼짐이면 받은 목록 그대로(같은 배열) → 지침도 같은 글
    const { talkToolsWith } = await import("../lib/talk/builtin/server");
    const off = talkToolsWith(([] as typeof TALK_TOOLS[number][]).concat(applyTalkTools({}) ?? []));
    assert.equal(off, TALK_TOOLS);
    assert.equal(talkSystemPrompt({ ...(off === TALK_TOOLS ? {} : { tools: off }) }), talkSystemPrompt({}));
    assert.ok(!TALK_TOOLS.some((tool) => tool.name === "apply_request"), "기본 도구 표에는 없다(켜졌을 때만 덧붙는다)");
    const on = talkToolsWith([APPLY_TOOL]);
    assert.notEqual(talkSystemPrompt({ tools: on }), talkSystemPrompt({}), "켜면 지침에 한 줄");
    // 대화 라우트가 그 문을 거친다
    assert.match(read("app/api/talk/route.ts"), /const builtin = talkBuiltinTools\(\{ operator: sees \}\)\.concat\(applyTalkTools\(\) \?\? \[\]\);\n\s*const tools = talkToolsWith\(builtin\);/);
    // 라우트 — 꺼져 있으면 로그인 · 몸을 보기 전에 404
    const saved = process.env.APPLY_REQUEST_ENABLED; delete process.env.APPLY_REQUEST_ENABLED;
    try {
      const customer = await import("../app/api/apply/route");
      const adminRoute = await import("../app/api/admin/apply/route");
      const req = (method: string) => new Request("https://oneulstart.com/api/apply?card=card-abc-123", { method, headers: { origin: "https://oneulstart.com", host: "oneulstart.com", "content-type": "application/json" }, ...(method === "GET" ? {} : { body: "{}" }) });
      assert.equal((await customer.GET(req("GET"))).status, 404);
      assert.equal((await customer.POST(req("POST"))).status, 404);
      assert.equal((await adminRoute.GET()).status, 404);
      assert.equal((await adminRoute.PATCH(req("PATCH"))).status, 404);
    } finally { if (saved === undefined) delete process.env.APPLY_REQUEST_ENABLED; else process.env.APPLY_REQUEST_ENABLED = saved; }
    const page = read("app/admin/apply/page.tsx");
    assert.match(page, /applyRequestEnabled\(\)/); assert.match(page, /notFound\(\)/);
    // 상태 점검 — 꺼지면 표가 없어도 막지 않는다
    const check = MIGRATION_CHECKS.find((row) => row.file === "20261212120000_apply_requests.sql");
    assert.ok(check && check.onlyWhen?.env === "APPLY_REQUEST_ENABLED");
    assert.deepEqual(check!.tables, ["apply_requests"]);
    const lookup = { table: (name: string) => (name === "apply_requests" ? "missing" as const : "ok" as const), column: () => "ok" as const, fn: () => "ok" as const };
    assert.equal(evaluateMigrations(lookup, {}).find((row) => row.file === check!.file)!.status, "optional");
    assert.equal(evaluateMigrations(lookup, { APPLY_REQUEST_ENABLED: "1" }).find((row) => row.file === check!.file)!.status, "missing");
    // 관리자 메뉴 줄을 늘리지 않는다(꺼진 화면이 그대로) — 관리자 신청 화면은 주소로만
    assert.doesNotMatch(read("app/admin/AdminNav.tsx"), /\/admin\/apply/);
  });

  await rule("6) 기록 · 문자 · 메일에 이름 · 전화 · 이메일 없음 — 알림은 (종류, 번호)만 · 같은 문자 길의 고정 문구", async () => {
    const { deps, notified } = world();
    const logs: string[] = [];
    const log = console.log, warn = console.warn, error = console.error;
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    console.warn = console.log; console.error = console.log;
    try {
      assert.ok((await submit(deps, "card-log-1", "office")).ok);
      assert.ok((await submit(deps, "card-log-2", "tax")).ok);
      await submitApply({ ...deps, notify: async () => { throw new Error(`boom ${NAME}`); } }, OWNER, { card: "card-log-3", kind: "tax", values: TAX_VALUES, consents: BOTH });
      await adminMoveApply(deps, { id: "00000000-0000-4000-8000-000000000001", expected: "new", state: "contacted" });
    } finally { console.log = log; console.warn = warn; console.error = error; }
    assert.ok(logs.length >= 3, "기록은 남는다");
    for (const line of logs) for (const secret of [NAME, PHONE, PHONE.replace(/-/g, ""), EMAIL, "마포구"]) assert.ok(!line.includes(secret), `기록에 ${secret}: ${line}`);
    assert.deepEqual(notified, [["office", "00000000-0000-4000-8000-000000000001"], ["tax", "00000000-0000-4000-8000-000000000002"]]);
    for (const kind of APPLY_KINDS) {
      assert.match(APPLY_SMS_TEXT[kind], /^\[오늘창업\] 새 신청 1건\((사무실|세무사)\)$/);
      const mail = applyMail(kind, "id-1");
      for (const text of [mail.subject, ...mail.lines]) { assert.doesNotMatch(text, /01[016789]\d{7,8}|@/); assert.ok(!text.includes(NAME)); }
    }
    // 서버 연결은 기존 운영자 문자 함수(새 문자 길 없음)
    const server = read("lib/apply/server.ts");
    assert.match(server, /notifyOwnerBySms\(id, kind === "office" \? "apply-office" : "apply-tax"\)/);
    // 규칙: 중계 길도 직접 길과 같은 글 — 신청 알림이 '새 문의' 문구로 나가지 않는다
    const relayPy = read("ops/owner-sms/relay.py");
    for (const [event, text] of [["apply-office", APPLY_SMS_TEXT.office], ["apply-tax", APPLY_SMS_TEXT.tax]] as const) assert.ok(relayPy.includes(`"${event}": "${text}"`), `중계 서버 글 표에 없는 신청 글: ${event}`);
    assert.match(read("lib/notify/owner-sms.ts"), /sendOwnerSmsRelay\(relay\.data, eventId!, controller\.signal, applyText \? requested as ApplySmsEvent : eventType\)/);
    assert.doesNotMatch(server, /fetch\(|aligo|relay/i, "문자 업체를 직접 부르지 않는다");
    // 같은 문자 함수가 신청 글을 보낸다(알리고 직접 길 — 가짜 DB · 가짜 fetch)
    const require = createRequire(import.meta.url);
    const moduleId = require.resolve("../lib/persistence"), prior = require.cache[moduleId];
    const env = { OWNER_SMS_ENABLED: "1", OWNER_SMS_TRANSPORT: "aligo", ALIGO_API_KEY: "synthetic-key-123", ALIGO_USER_ID: "synthetic", OWNER_SMS_MODE: "test", OWNER_SMS_FROM: "0212345678", OWNER_SMS_TO: "01000000000", OWNER_SMS_DAILY_LIMIT: "10" };
    const priorEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    const db = { rpc: () => ({ abortSignal: () => ({ retry: () => Promise.resolve({ data: 1, error: null }) }) }) };
    const mod = new Module(moduleId); mod.filename = moduleId; mod.loaded = true; mod.exports = { getServerSupabase: () => db }; require.cache[moduleId] = mod;
    const originalFetch = globalThis.fetch; const sent: string[] = [];
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => { sent.push(String(init?.body ?? "")); return Response.json({ result_code: 1, msg_id: 1, success_cnt: 1, error_cnt: 0, msg_type: "SMS" }); }) as typeof fetch;
    Object.assign(process.env, env);
    try {
      const smsPath = require.resolve("../lib/notify/owner-sms"); delete require.cache[smsPath];
      const { notifyOwnerBySms } = require("../lib/notify/owner-sms") as typeof import("../lib/notify/owner-sms");
      assert.equal((await notifyOwnerBySms("00000000-0000-4000-8000-000000000009", "apply-tax")).status, "test_accepted");
      const body = new URLSearchParams(sent[0]);
      assert.equal(body.get("msg"), APPLY_SMS_TEXT.tax);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [key, value] of Object.entries(priorEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
      if (prior) require.cache[moduleId] = prior; else delete require.cache[moduleId];
    }
  });

  await rule("7) 하루 신청 수 한도 — 계정당 기본 5 · 한국 날짜가 바뀌면 다시", async () => {
    assert.equal(applyDaily({}), 5); assert.equal(applyDaily({ APPLY_REQUEST_DAILY: "2" }), 2); assert.equal(applyDaily({ APPLY_REQUEST_DAILY: "999" }), 50); assert.equal(applyDaily({ APPLY_REQUEST_DAILY: "abc" }), 5);
    const clock = { now: NOW };
    const { deps, notified } = world({ clock });
    for (let i = 1; i <= 5; i++) assert.ok((await submit(deps, `card-day-${i}`)).ok, `${i}번째`);
    const sixth = await submit(deps, "card-day-6");
    assert.ok(!sixth.ok && sixth.error === "daily_limit");
    assert.equal(notified.length, 5);
    // 다른 계정은 따로
    assert.ok((await submitApply(deps, "owner-hash-b", { card: "card-day-6", kind: "office", values: OFFICE_VALUES, consents: BOTH })).ok);
    // 한국 자정(UTC 15시)이 지나면 다시
    clock.now = new Date("2026-12-09T15:00:01Z");
    assert.ok((await submit(deps, "card-day-7")).ok);
    assert.ok(read("ops/feature-switches.ts").includes("APPLY_REQUEST_ENABLED"));
  });

  await rule("8) 같은 카드 두 번 눌러도 한 건 — 알림도 한 번", async () => {
    const { deps, store, notified } = world();
    const [a, b] = await Promise.all([submit(deps, "card-twice-1"), submit(deps, "card-twice-1")]);
    const c = await submit(deps, "card-twice-1");
    assert.ok(a.ok && b.ok && c.ok);
    assert.equal(a.request.id, c.request.id); assert.equal(b.request.id, c.request.id);
    assert.equal(c.duplicate, true);
    assert.equal(await store.countSince(OWNER, "2000-01-01T00:00:00Z"), 1);
    assert.equal(notified.length, 1);
    // 한도에 걸린 날에도 이미 낸 카드는 그 한 건을 돌려준다
    const tight = world({ daily: 1 });
    assert.ok((await submit(tight.deps, "card-tight-1")).ok);
    const again = await submit(tight.deps, "card-tight-1");
    assert.ok(again.ok && again.duplicate);
  });

  await rule("9) 휴대폰 번호 꼴 — 01X 만 · 줄표 · 띄어쓰기는 지우고 숫자만 저장", async () => {
    assert.equal(cleanPhone("010-2345-6789"), "01023456789"); assert.equal(cleanPhone("011 234 5678"), "0112345678");
    for (const bad of ["02-123-4567", "0101234", "010-1234-56789", "+82 10 1234 5678", "abc"]) {
      assert.equal(cleanPhone(bad), null, bad);
      const out = checkApply("office", { ...OFFICE_VALUES, phone: bad }, BOTH, NOW);
      assert.ok(!out.ok && out.code === "fields" && out.fields.phone === "phone", bad);
    }
    const { deps, store } = world();
    const out = await submit(deps, "card-phone-1");
    assert.ok(out.ok);
    assert.equal((await store.byCard(OWNER, "card-phone-1"))!.values.phone, "01023456789");
  });

  await rule("10) 상태 옮기기는 운영자만 — 손님 길에 상태 바꾸기 없음 · 관리자 세션 먼저 · 표의 다음 상태로만 · 본 상태일 때만", async () => {
    assert.deepEqual([...APPLY_STATES], ["new", "contacted", "handed", "done"]);
    const { deps, store } = world();
    // 손님이 상태를 실어 보내도 새 신청으로만
    const out = await submit(deps, "card-state-1", "office", { state: "done", memo: "x" });
    assert.ok(out.ok && out.request.state === "new");
    const row = (await store.byCard(OWNER, "card-state-1"))!;
    assert.equal(row.memo, "");
    // 손님 라우트에는 PATCH 가 없고, 상태 · 메모 함수를 부르지 않는다
    const customer = read("app/api/apply/route.ts");
    assert.doesNotMatch(customer, /export (async )?function (PATCH|PUT|DELETE)/);
    assert.doesNotMatch(customer, /adminMoveApply|adminMemoApply|adminListApply/);
    // 관리자 라우트는 무엇보다 먼저 관리자 세션
    const admin = read("app/api/admin/apply/route.ts");
    for (const handler of ["GET", "PATCH"]) {
      const body = admin.split(`export async function ${handler}`)[1] ?? "";
      const gate = body.indexOf("hasAdminSession"), use = body.search(/adminListApply|adminMoveApply|adminMemoApply/);
      assert.ok(gate > 0 && use > gate, `${handler}: 관리자 세션을 먼저 본다`);
    }
    // 표의 다음 상태로만
    assert.deepEqual(APPLY_NEXT.done, []);
    const skip = await adminMoveApply(deps, { id: row.id, expected: "new", state: "handed" });
    assert.ok(!skip.ok && skip.error === "bad_move");
    const ok = await adminMoveApply(deps, { id: row.id, expected: "new", state: "contacted" });
    assert.ok(ok.ok && ok.request.state === "contacted");
    const stale = await adminMoveApply(deps, { id: row.id, expected: "new", state: "contacted" });
    assert.ok(!stale.ok && stale.error === "conflict", "이미 바뀐 상태면 다시 바꾸지 않는다");
    assert.ok((await adminMoveApply(deps, { id: row.id, expected: "contacted", state: "handed" })).ok);
    assert.ok((await adminMoveApply(deps, { id: row.id, expected: "handed", state: "done" })).ok);
    const memo = await adminMemoApply(deps, { id: row.id, memo: "  내일 다시 전화  " });
    assert.ok(memo.ok && memo.request.memo === "내일 다시 전화");
    assert.ok(!(await adminMemoApply(deps, { id: row.id, memo: "x".repeat(1001) })).ok);
    // 손님 보기에는 운영자 메모 · 값이 없다
    const mine = await mineApply(deps, OWNER, "card-state-1");
    assert.ok(mine && mine !== "bad");
    assert.deepEqual(Object.keys(mine).sort(), ["createdAt", "id", "kind", "state"]);
    assert.equal(await mineApply(deps, "owner-hash-b", "card-state-1"), null, "남의 카드는 없음");
  });

  await rule("11) 카드 · 기록 — 카드에 이름 · 전화 없음 · AI 에게 가는 줄에 값 없음 · 도구는 말하지 않은 글 값을 버린다", async () => {
    const dirty = cleanApplyCard({ kind: "apply", id: "toolu_card_1", apply: "office", title: "x", line: "y", prefill: { name: NAME, phone: PHONE, email: EMAIL, region: "서울 마포구", bizType: "corp", officePick: "nope", memo: "주민번호 900101-1234567" } });
    assert.ok(dirty);
    assert.deepEqual(dirty!.prefill, { bizType: "corp", region: "서울 마포구" });
    assert.equal(dirty!.title, APPLY_TITLE.office, "제목은 표에서");
    const history = applyHistory(dirty!);
    assert.ok(!history.includes("마포구") && !history.includes("corp"));
    // 대화 기록 저장 · AI 기록 길을 거친다
    const messages = cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: 1, cards: [dirty] }]);
    assert.equal(messages[0]?.cards?.[0]?.kind, "apply");
    const turn = talkHistory(messages)[0]!.text;
    assert.ok(turn.includes("신청 카드") && !turn.includes("마포구"));
    // 도구 — 말하지 않은 지역은 버리고, 이름 · 전화는 받지 않는다
    const emitted: unknown[] = [], say: string[] = [];
    const context = { said: ["서울 마포구에서 온라인 쇼핑몰을 하려고 해요. 작심스페이스로 계약하고 싶어요"], now: () => NOW, emit: (event: unknown) => emitted.push(event), turn: { say, question: "", cards: 0 } } as unknown as TalkToolContext;
    const result = await APPLY_TOOL.run!(context, { kind: "office", region: "서울 마포구", industry: "카페", officePick: "zaksimspace", bizType: "personal", name: NAME, phone: PHONE }, "toolu_card_2") as { status: string };
    assert.equal(result.status, "waiting_for_founder");
    const card = (emitted[0] as { card: { prefill: Record<string, string> } }).card;
    assert.deepEqual(card.prefill, { bizType: "personal", region: "서울 마포구", officePick: "zaksimspace" }, "카페는 손님이 말하지 않았다");
    assert.equal(say[0], APPLY_SAY.office);
    assert.equal(APPLY_TOOL.ends, true);
    const taxCard = await APPLY_TOOL.run!({ ...context, said: ["세무사 연결해 줘. 기장 맡기고 싶어"] } as TalkToolContext, { kind: "tax", want: "bookkeeping", sales: "lots" }, "toolu_card_3");
    assert.ok(taxCard);
    assert.deepEqual((emitted[1] as { card: { prefill: Record<string, string> } }).card.prefill, { want: "bookkeeping" });
    // 카드 번호는 신청 한 건의 열쇠(계정 + 카드) — 같은 호출 번호가 다시 와도(가짜 AI 를 다시 켠 미리보기) 카드끼리 겹치지 않고, 저장 · 불러오기 검사를 통과한다
    await APPLY_TOOL.run!(context, { kind: "office" }, "toolu_card_2");
    const ids = emitted.map((event) => (event as { card: { id: string } }).card.id);
    assert.equal(new Set(ids).size, ids.length, "카드 번호가 겹치지 않는다");
    for (const id of ids) assert.ok(cleanApplyCard({ kind: "apply", id, apply: "office", prefill: {} }) && isCardId(id), id);
  });

  await rule("12) 공유 파일 — 탈퇴 때 지움 · 스위치 표 on(처리방침 줄과 함께) · 마이그레이션 파일(RLS · 서비스 열쇠 · 유일 제약 · 금지 칸 없음) · 시험 줄", () => {
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("apply_requests", "owner_hash", ownerHash\)/);
    const row = FEATURE_SWITCHES.find((item) => item.env === "APPLY_REQUEST_ENABLED");
    assert.ok(row && row.state === "on", "스위치 표 — 2026-12-09 사장님 OK 로 켬");
    // 켠 스위치는 처리방침의 수집 · 보관 · 제3자 제공 줄과 함께 간다
    const legal = read("lib/platform-legal/domain.ts");
    for (const line of ["사무실 계약 신청·세무사 상담 신청(선택):", "사무실 계약 신청·세무사 상담 신청 기록:", "사무실 계약 신청 — 제공받는 자:", "세무사 상담 신청 — 제공받는 자:"]) assert.ok(legal.includes(line), `처리방침에 없는 줄: ${line}`);
    const file = "supabase/migrations/20261212120000_apply_requests.sql";
    assert.ok(existsSync(join(ROOT, file)));
    const sql = read(file);
    assert.ok(sql.includes("alter table public.apply_requests enable row level security;") && sql.includes("revoke all on public.apply_requests from public, anon, authenticated;") && sql.includes("grant all on public.apply_requests to service_role;"), "서비스 열쇠만");
    assert.match(sql, /create unique index if not exists apply_requests_owner_card on public\.apply_requests \(owner_hash, card_id\)/);
    assert.match(sql, /state in \('new', 'contacted', 'handed', 'done'\)/);
    assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /resident|rrn|password|account_no|card_no|hometax|id_photo/i);
    assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("apply-request"\)/);
    // 관리자 화면 · 손님 시트는 i18n(화면 파일에 한국어를 늘리지 않는다)
    for (const path of ["app/plan/talk/TalkApply.tsx", "app/admin/apply/AdminApply.tsx", "app/admin/apply/page.tsx", "app/api/apply/route.ts", "app/api/admin/apply/route.ts"]) assert.doesNotMatch(read(path).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /["'`>][^"'`<]*[가-힣]/, `${path}: 한국어 직접 글 없음`);
  });

  if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\napply-request: all rules passed");
}

void main();
