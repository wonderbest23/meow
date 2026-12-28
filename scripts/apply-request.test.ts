import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import Module, { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOGS } from "../lib/i18n";
import { ko } from "../lib/i18n/messages/ko";
import { APPLY_CONTACT_DAYS, APPLY_DAILY_DEFAULT, applyDaily, applyRequestEnabled } from "../lib/apply/config";
import { APPLY_BANNED_WORDS, APPLY_FAILURE_LINES, APPLY_SAY, APPLY_SMS_TEXT, APPLY_TITLE, applyMail } from "../lib/apply/copy";
import { applyHistory, cleanApplyCard } from "../lib/apply/card";
import { APPLY_NEXT, APPLY_STATES, checkApply, cleanPhone, isCardId, privateValue, type ApplyFieldError } from "../lib/apply/domain";
import { refusalShown } from "../lib/apply/refusal";
import { APPLY_BASIS_TOTAL, APPLY_CONSENT_VERSION, APPLY_CONSENTS, APPLY_FIELDS, APPLY_KINDS, APPLY_OFFICES, chatFieldsFor, fieldsFor, findField, OFFICE_UNDECIDED, requiredFor, sheetGroups, summaryLines, type ApplyField, type ApplyKind } from "../lib/apply/fields";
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
 *   2) 필수 칸 검증: 필수는 두 갈래 모두 이름 · 휴대폰뿐(기대 바꿈 2026-12-22 — 신청은 접수라 나머지는 통화에서 묻는다) · 그 둘과 동의 둘이면 통과 · 넣은 선택 칸은 그대로 검사(고르는 칸은 표의 값만 · 시작일은 오늘~1년)
 *   3) 동의: 개인정보 수집 · 이용 / 업체 · 세무사 제공 — 하나라도 없으면 저장도 알림도 없다 · 시트의 '모두 동의'는 두 체크를 한꺼번에 누르는 길일 뿐(제 상태 없음 · 하나씩 따로 체크 · 해제) · 동의 글은 버전과 함께만 바뀐다
 *   4) 금지 칸 · 낱말: 주민등록번호 · 홈택스 / 인증서 비밀번호 · 계좌 · 카드 · 신분증 칸이 없다 · 그런 값은 어느 칸에서도 거절 · 소개 대가 · 할인 · 광고 말이 글 어디에도 없다(세무사법 제2조의2)
 *   5) 꺼짐 = 변화 없음: 도구 목록 · 지침 · 라우트(404) · 관리자 화면 · 상태 점검이 지금과 같다
 *   6) 기록 · 문자 · 메일에 이름 · 전화 · 이메일 없음 — 알림은 (종류, 번호)만 · 운영자 문자는 같은 보내기 길에서 고정 문구
 *   7) 하루 신청 수 한도(계정당, 기본 5 · 한국 날짜) · 8) 같은 카드 두 번 = 한 건(알림 한 번) · 9) 휴대폰 번호 꼴
 *  10) 상태 옮기기는 운영자만: 손님 길에는 상태를 바꾸는 길이 없다 · 관리자 길은 관리자 세션 먼저 · 표의 다음 상태로만 · 본 상태일 때만
 *  11) 카드 · 기록: 카드에 이름 · 전화가 끼지 않는다 · AI 에게 다시 가는 줄에 값이 없다 · 도구는 손님이 말하지 않은 글 값을 버린다
 *  12) 공유 파일: 탈퇴 때 지움 · 스위치 표 on(처리방침 줄과 함께) · 새 표는 마이그레이션 파일만(RLS · 서비스 열쇠 · 유일 제약)
 *  13) 신청서 시트는 세 묶음(2026-12-22 사장님: 신청서가 복잡하고 어려워 보인다 — 칸 12개 · 2.3 화면): 대화에서 채운 칸 = 요약 상자 하나([바꾸기]) · 필수 칸 = 늘 보이는 입력칸 ·
 *      나머지 = 접힌 '더 적어 두기 · 선택'. 묶음은 표(sheetGroups)에서, 화면은 그 셋을 그대로 그린다. 눌러서 재는 쪽은 화면 규칙 scripts/ui-rules.d/apply-sheet-simple.mjs
 *  14) 잘못 표시는 꼬리표(칸 이름 · [모두 동의] 옆 낱말 하나) — 칸 아래 글 · 단추 위 한 줄로 같은 말을 또 하지 않는다 · 화면 낭독도 한 번만 읽는다
 *  15) 서버가 거절하면 폼에 보이는 까닭이 늘 하나 이상(꼬리표 아니면 단추 위 한 줄 — 표 lib/apply/refusal.ts) · 글 없는 꼬리표는 붙이지 않는다 · 그 한 줄은 시트를 닫을 때 지운다(다시 열 때 지우지 않는다)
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
/** 화면 소스 — 주석을 뺀 글 */
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
/**
 * 동의 글 잠금 — 동의 글(다섯 언어의 apply.consent.* · apply.to.*)의 지문을 동의 글 버전(APPLY_CONSENT_VERSION)마다 적어 둔다.
 * 동의 글을 한 글자라도 바꾸면 버전을 올리고 여기에 새 줄을 더한다(옛 줄은 그대로 — 그 버전으로 동의한 신청 줄이 남아 있다). 화면만 고치는 PR 은 이 표를 건드리지 않는다.
 */
// 2026-12-22 — 접힌 동의 줄에 적는 동의마다의 짧은 이름(apply.consent.short.*)을 더했다(사장님: 한 번에 모두 동의 · 동의가 너무 많은 자리를 차지한다). 동의 줄 · 자세한 글은 그대로
// 2026-12-28 — 글 끝의 '(필수)'를 떼어 글 앞의 표시(consent.required)로 옮겼다(사장님: 동의 디자인은 이걸 참고해 — 요즘IT 1174). 그래서 지문에 그 표시도 넣는다. 무엇에 동의하는지는 그대로
const CONSENT_TEXT_LOCK: Record<string, string> = { "2026-12-09": "ab87b2586ac6e497bd91fdf4db6cc0b5b8494216416cc1ca7b3a7138df42ec52", "2026-12-22": "d7579c0bb880f948e3e9d51e818403adebd2ee7e412e67759ac04a8004a3ee66", "2026-12-28": "345856c31b34be690f4594e519b601457be79dd643773cf534f3837bbe8961f5" };
const consentTextPrint = () => createHash("sha256").update(Object.entries(CATALOGS).flatMap(([locale, catalog]) => Object.entries(catalog as Record<string, string>).filter(([key]) => /^apply\.(consent|to)\.|^consent\.required$/.test(key)).map(([key, value]) => `${locale}\t${key}\t${value}`)).sort().join("\n")).digest("hex");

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

  await rule("2) 필수 칸 검증 — 필수는 이름 · 휴대폰뿐(기대 바꿈 2026-12-22) · 그 둘과 동의 둘이면 통과 · 넣은 선택 칸은 그대로 검사(표의 값만 · 시작일 오늘~1년)", async () => {
    // 기대 바꿈 2026-12-22 — 사장님: 신청서가 복잡하고 과정이 어려워 보인다. 이 신청은 계약이 아니라 접수(오늘창업이 먼저 받아 영업일 2일 안에 연락)라 이름 · 휴대폰만 꼭 받고, 나머지는 통화에서 묻는다(그전: 사무실 9칸 · 세무사 8칸이 필수)
    const MUST = ["name", "phone"], LEAST = { name: NAME, phone: PHONE }, SAVED = { name: NAME, phone: PHONE.replace(/-/g, "") };
    for (const kind of APPLY_KINDS) {
      assert.deepEqual(requiredFor(kind), MUST, `${kind}: 필수는 이름 · 휴대폰뿐`);
      for (const field of fieldsFor(kind)) assert.deepEqual([...field.required], MUST.includes(field.id) ? [...APPLY_KINDS] : [], `${field.id}: 표의 필수 갈래`);
      const empty = checkApply(kind, {}, BOTH, NOW);
      assert.ok(!empty.ok && empty.code === "fields");
      assert.deepEqual(Object.keys((empty as { fields: Record<string, string> }).fields).sort(), [...requiredFor(kind)].sort(), `${kind}: 필수 칸 = 표`);
      assert.ok(Object.values((empty as { fields: Record<string, string> }).fields).every((why) => why === "required"));
      // 이름 · 휴대폰과 동의 둘만으로 통과한다 — 남는 값도 그 둘뿐
      const least = checkApply(kind, LEAST, BOTH, NOW);
      assert.ok(least.ok, `${kind}: 이름 · 휴대폰 + 동의 둘이면 통과`);
      assert.deepEqual(least.ok && least.values, SAVED);
      // 둘 가운데 하나가 빠지면 그 칸만 막힌다(다른 칸이 다 차 있어도)
      for (const id of MUST) for (const base of [LEAST, VALUES[kind]]) {
        const out = checkApply(kind, { ...base, [id]: " " }, BOTH, NOW);
        assert.ok(!out.ok && out.code === "fields", `${kind}: ${id} 없이는 안 된다`);
        assert.deepEqual((out as { fields: Record<string, string> }).fields, { [id]: "required" });
      }
      const full = checkApply(kind, VALUES[kind], BOTH, NOW);
      assert.ok(full.ok, `${kind}: 다 채우면 통과`);
      // 표에 없는 칸은 버린다
      const extra = checkApply(kind, { ...VALUES[kind], rrn: "x", password: "y" }, BOTH, NOW);
      assert.ok(extra.ok && !("rrn" in extra.values) && !("password" in extra.values));
      // 다른 갈래 칸도 버린다
      assert.ok(full.ok && Object.keys(full.values).every((id) => fieldsFor(kind).some((field) => field.id === id)));
      // 서버 길도 같다 — 이름 · 휴대폰만으로 한 건 저장(값은 그 둘) · 알림 한 번
      const { deps, store, notified } = world();
      const saved = await submitApply(deps, OWNER, { card: `card-least-${kind}`, kind, values: LEAST, consents: BOTH });
      assert.ok(saved.ok && !saved.duplicate, `${kind}: 서버도 이름 · 휴대폰만으로 받는다`);
      assert.deepEqual((await store.byCard(OWNER, `card-least-${kind}`))!.values, SAVED);
      assert.equal(notified.length, 1);
    }
    // 선택 칸은 비워도 되지만, 넣었으면 그대로 검사한다 — 고르는 칸은 표의 값만 · 시작일은 오늘~1년 · 이메일 꼴
    const bad = checkApply("tax", { ...TAX_VALUES, want: "anything" }, BOTH, NOW);
    assert.ok(!bad.ok && bad.code === "fields" && bad.fields.want === "option");
    for (const date of ["2026-12-08", "2028-01-01", "2026-13-01", "2026-02-30", "내일"]) for (const base of [OFFICE_VALUES, LEAST]) {
      const out = checkApply("office", { ...base, startDate: date }, BOTH, NOW);
      assert.ok(!out.ok && out.code === "fields" && out.fields.startDate === "date", `시작일 ${date} 거절`);
    }
    assert.ok(checkApply("office", { ...OFFICE_VALUES, startDate: "2026-12-09" }, BOTH, NOW).ok, "오늘 시작은 된다");
    for (const base of [OFFICE_VALUES, LEAST]) {
      const mail = checkApply("office", { ...base, email: "not-mail" }, BOTH, NOW);
      assert.ok(!mail.ok && mail.code === "fields" && mail.fields.email === "email");
    }
    assert.ok(!checkApply("other", OFFICE_VALUES, BOTH, NOW).ok);
    // 세무사 갈래의 모를 수 있는 칸에는 '모름'
    for (const id of ["taxType", "sales", "staff", "situation"]) assert.ok(fieldsFor("tax").find((field) => field.id === id)?.options?.includes("unknown"), `${id}: 모름`);
  });

  await rule("3) 동의 둘 다 없으면 저장 · 알림 없음 — '모두 동의'는 두 체크를 한꺼번에 누르는 길일 뿐 · 동의 글은 버전과 함께만 바뀐다", async () => {
    for (const consents of [{}, { privacy: true }, { provide: true }, { privacy: "yes", provide: true }]) {
      const { deps, store, notified } = world();
      const out = await submitApply(deps, OWNER, { card: "card-consent-1", kind: "office", values: OFFICE_VALUES, consents });
      assert.ok(!out.ok && out.error === "consent", JSON.stringify(consents));
      assert.equal(await store.countSince(OWNER, "2000-01-01T00:00:00Z"), 0);
      assert.equal(notified.length, 0);
    }
    // 필수가 이름 · 휴대폰으로 줄어도 동의는 여전히 둘을 따로 — 하나만이면 빠진 것을 알려 주고 저장하지 않는다. '모두'라는 값은 서버가 모른다
    for (const kind of APPLY_KINDS) for (const [consents, missing] of [[{ privacy: true }, ["provide"]], [{ provide: true }, ["privacy"]], [{}, ["privacy", "provide"]], [{ all: true }, ["privacy", "provide"]]] as const) {
      const out = checkApply(kind, { name: NAME, phone: PHONE }, consents, NOW);
      assert.ok(!out.ok && out.code === "consent", `${kind} ${JSON.stringify(consents)}`);
      assert.deepEqual((out as { missing: string[] }).missing, missing);
      const { deps, store } = world();
      const saved = await submitApply(deps, OWNER, { card: "card-consent-2", kind, values: { name: NAME, phone: PHONE }, consents });
      assert.ok(!saved.ok && saved.error === "consent");
      assert.equal(await store.countSince(OWNER, "2000-01-01T00:00:00Z"), 0);
    }
    assert.deepEqual([...APPLY_CONSENTS], ["privacy", "provide"]);
    // 동의 글 · 버전 — 글을 바꾸면 버전을 올리고 잠금 표에 새 줄(이 PR 처럼 화면만 고칠 때는 지문이 그대로다)
    assert.equal(CONSENT_TEXT_LOCK[APPLY_CONSENT_VERSION], consentTextPrint(), `동의 글(apply.consent.* · apply.to.*)이 버전 ${APPLY_CONSENT_VERSION} 의 글과 달라요 — 글을 바꿨으면 버전을 올리고 잠금 표에 더한다`);
    assert.equal(APPLY_CONSENT_VERSION, "2026-12-28");
    /*
     * 화면 — 체크 상자는 둘:
     *   ㉠ 표(APPLY_CONSENTS)를 돌며 동의마다 하나 — 제 값(agree[name])만 바꾼다(따로 체크 · 따로 해제)
     *   ㉡ '모두 동의' 하나 — 제 상태가 없다: 체크 모양은 '표의 동의가 모두 체크됨'에서 나오고, 누르면 표의 동의를 모두 같은 값으로 둔다
     * 서버로 가는 것은 동의마다의 값(agree) 그대로다. (기대 바꿈 2026-12-22: 체크 상자 1 → 2 — '모두 동의' 한 줄을 더했다. 동의마다 따로 체크하는 상자는 그대로)
     */
    const sheet = code("app/plan/talk/TalkApply.tsx");
    assert.equal((sheet.match(/type="checkbox"/g) ?? []).length, 2, "체크 상자는 동의마다 하나(표를 돌며) + '모두 동의' 하나");
    assert.match(sheet, /APPLY_CONSENTS\.map\(\(name\) => [\s\S]{0,300}?<input type="checkbox" checked=\{agree\[name\]\} onChange=\{\(event\) => \{ setAgree\(\(current\) => \(\{ \.\.\.current, \[name\]: event\.target\.checked \}\)\);[^}]*\}\} data-apply-consent=\{name\} \/>/, "동의마다 체크 상자 — 제 값만 바꾼다");
    assert.match(sheet, /const all = APPLY_CONSENTS\.every\(\(name\) => agree\[name\]\);/, "'모두 동의' 모양 = 표의 동의가 모두 체크됨");
    assert.match(sheet, /<input ref=\{agreeBox\} type="checkbox" checked=\{all\} onChange=\{\(event\) => agreeAll\(event\.target\.checked\)\} aria-invalid=\{noAgree \? true : undefined\} aria-describedby=\{noAgree \? agreeBad : undefined\} data-apply-consent-all="" \/>/, "'모두 동의' 체크 상자");
    assert.match(sheet, /const agreeAll = \(on: boolean\) => \{ setAgree\(Object\.fromEntries\(APPLY_CONSENTS\.map\(\(name\) => \[name, on\]\)\) as Record<ApplyConsent, boolean>\);/, "'모두 동의'는 표의 동의를 모두 같은 값으로");
    assert.equal((sheet.match(/setAgree\(/g) ?? []).length, 2, "동의 값을 바꾸는 곳은 둘뿐(동의마다 · 모두)");
    assert.equal((sheet.match(/useState<Record<ApplyConsent, boolean>>/g) ?? []).length, 1, "동의 상태는 하나(동의마다의 값) — '모두'의 상태는 따로 없다");
    assert.match(sheet, /consents: agree \}\)/, "서버로는 동의마다의 값 그대로");
    /*
     * 접힌 채로는 한 줄(2026-12-22 사장님: 한 번에 모두 동의하게 해야 하는데 동의가 너무 많은 자리를 차지한다 — 화면에서 재는 것은 scripts/ui-rules.d/apply-sheet-simple.mjs ④ ⑤ ⑩):
     *   [모두 동의] 줄에 '무엇에 동의하는지'가 옅은 한 줄로 — 표의 동의마다 짧은 이름(동의 글 잠금 안의 apply.consent.short.*)
     *   [보기]는 하나 — 그 안에 동의마다의 체크 줄과 자세한 글. 짧은 이름 표는 동의 · 신청 갈래마다 다 있어야 타입이 맞는다
     */
    assert.equal((sheet.match(/data-apply-consent-view/g) ?? []).length, 1, "[보기]는 하나(동의 묶음에)");
    // [보기]는 이 시트의 다른 펼침 줄([바꾸기] · [더 적어 두기])과 같은 꼴 — <details> · <summary>, 그림은 상태 하나를 따른다. 손으로 지은 <button> 이 아니다(scripts/talk-card-parts.test.ts 6)
    assert.match(sheet, /<details className=\{own\.fold\} open=\{view\}>\s*<summary className=\{own\.view\} aria-expanded=\{view\} onClick=\{flip\(setView\)\} data-apply-consent-view="">/, "[보기]는 펼침 상태를 알리는 펼침 줄");
    assert.match(sheet, /<div className=\{own\.each\}>\s*\{APPLY_CONSENTS\.map\(\(name\) => /, "동의마다의 체크 줄은 [보기] 안에");
    assert.match(sheet, /const CONSENT_SHORT: Record<ApplyConsent, Record<ApplyKind, MessageKey>> = \{/, "짧은 이름 표 — 동의 × 신청 갈래");
    assert.match(sheet, /const consentNames = APPLY_CONSENTS\.map\(\(name\) => tr\(CONSENT_SHORT\[name\]\[card\.apply\]\)\)\.join\(tr\("apply\.consent\.short\.join"\)\);/, "접힌 줄의 한 줄 = 표의 동의마다 짧은 이름");
    assert.match(sheet, /<span className=\{own\.allText\}><span className=\{own\.name\}><strong>\{tr\("apply\.sheet\.agreeAll"\)\}<\/strong>[^\n]*<\/span><span className=\{own\.allNames\} data-apply-consent-names="">\{consentNames\}<\/span><\/span>/, "[모두 동의] 줄에 무엇에 동의하는지가 함께 있다");
    const shortKeys = [...new Set([...sheet.matchAll(/"(apply\.consent\.short\.[A-Za-z]+)"/g)].map((hit) => hit[1]!))];
    assert.ok(shortKeys.length >= APPLY_CONSENTS.length + 1, "짧은 이름 열쇠가 동의 수보다 적다");
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      const table = catalog as Record<string, string>;
      for (const key of shortKeys) assert.ok(table[key], `${locale}: ${key}`);
      assert.deepEqual(Object.keys(table).filter((key) => key.startsWith("apply.consent.short.")).sort(), [...shortKeys].sort(), `${locale}: 안 쓰는 짧은 이름 열쇠가 있거나 빠졌다`);
    }
    // 서버 쪽 동의 안내 한 줄(대화 길 — lib/apply/copy.ts)은 '몇 개'를 세지 않는다(접힌 화면에 보이는 체크는 [모두 동의] 하나). 시트에는 그 한 줄이 없다 — 동의 줄의 꼬리표가 말한다(규칙 14)
    assert.ok(!/두 개|both/.test(read("lib/apply/copy.ts")), "동의 안내가 체크 수를 센다");
    // 동의마다 자세한 글은 그 동의 줄 아래에([보기]를 펴면 함께 보인다) — 글은 그대로(개인정보 · 사무실 제공 · 세무사 제공)
    assert.match(sheet, /data-apply-consent-detail=\{name\}>\{sentences\(tr\(name === "privacy" \? "apply\.consent\.privacyDetail" : card\.apply === "tax" \? "apply\.consent\.provideTax" : "apply\.consent\.provideOffice"\)\)\.map\(/);
    assert.match(sheet, /name === "provide" \? tr\("apply\.consent\.provide", \{ to: tr\(`apply\.to\.\$\{card\.apply\}`\) \}\) : tr\(`apply\.consent\.\$\{name\}`\)/, "동의 줄의 글도 그대로");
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
    const serverTexts = [...Object.values(APPLY_FAILURE_LINES), ...Object.values(APPLY_SAY), ...Object.values(APPLY_TITLE), ...Object.values(APPLY_SMS_TEXT), ...applyMail("tax", "x").lines, applyMail("tax", "x").subject];
    for (const text of [...koTexts, ...serverTexts, APPLY_TOOL.description, APPLY_TOOL.when]) assert.doesNotMatch(text, APPLY_BANNED_WORDS, `금지 낱말: ${text}`);
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      if (locale === "ko") continue;
      for (const [key, value] of Object.entries(catalog as Record<string, string>)) if (key.startsWith("apply.")) assert.doesNotMatch(value, /\b(fee|fees|commission|referral|discount|partner(ed)?|recommend(ed)?|best|top ?1|no\.? ?1)\b|手数料|紹介料|割引|提携|おすすめ|佣金|手续费|折扣|合作伙伴|推荐|hoa hồng|phí giới thiệu|giảm giá|đối tác|đề xuất/i, `${locale} ${key}: ${value}`);
    }
    for (const text of [APPLY_TOOL.description]) assert.doesNotMatch(text, /\bfee|commission|discount|partner|recommend/i);
    // 세무사 갈래 안내 — 세무사를 선택하기 전에는 연락처를 세무사에게 넘기지 않는다 · 연결 요금 없음
    assert.ok(koTexts.some((text) => text.includes("세무사를 선택하기 전에는 연락처를 세무사에게 넘기지 않아요")), "세무사 안내 한 줄");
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

  await rule("13) 신청서 시트는 세 묶음 — 대화에서 채운 칸 = 요약 상자 · 필수 칸 = 늘 보이는 입력칸 · 나머지 = 접힌 '더 적어 두기' · 묶음은 표에서, 화면은 그대로 그린다", () => {
    const ids = (group: readonly ApplyField[]) => group.map((field) => field.id);
    for (const kind of APPLY_KINDS) {
      const all = fieldsFor(kind), chat = chatFieldsFor(kind);
      // 채운 것이 없으면 요약 상자가 없고, 늘 보이는 칸은 필수 칸(이름 · 휴대폰)뿐 — 나머지는 모두 접힌 묶음
      const none = sheetGroups(kind, {});
      assert.deepEqual(ids(none.known), []);
      assert.deepEqual(ids(none.must), ["name", "phone"], `${kind}: 늘 보이는 입력칸`);
      assert.deepEqual(ids(none.more), ids(all.filter((field) => !field.required.includes(kind))));
      // 무엇을 채워 와도 — 세 묶음이 표의 칸을 빠짐없이 · 겹침 없이 · 표 순서대로 나누고, 늘 보이는 칸은 그대로다
      for (const filled of [chat.slice(0, 1), chat.slice(1, 4), chat.filter((_, index) => index % 2 === 0), chat]) {
        const prefill = Object.fromEntries(filled.map((field) => [field.id, field.options?.[0] ?? "값"]));
        const groups = sheetGroups(kind, prefill);
        assert.deepEqual(ids(groups.known), ids(filled), `${kind}: 채운 대화 칸 = 요약 상자(표 순서)`);
        assert.deepEqual(ids(groups.must), ["name", "phone"]);
        assert.deepEqual([...ids(groups.known), ...ids(groups.must), ...ids(groups.more)].sort(), ids(all).sort(), `${kind}: 세 묶음 = 표의 칸 전부`);
        for (const group of [groups.known, groups.must, groups.more]) assert.deepEqual(ids(group), ids(all.filter((field) => group.includes(field))), "묶음 안은 표 순서");
      }
      // 대화 칸이 아닌 값(이름 · 휴대폰 · 이메일)과 빈 값은 실려 와도 요약 상자로 가지 않는다
      assert.deepEqual(ids(sheetGroups(kind, { name: NAME, phone: PHONE, email: EMAIL, region: "" }).known), []);
    }
    // 요약 두 줄 — 첫 줄은 핵심 값(지역 · 종류 · 고른 사무실 · 원하는 일), 둘째 줄은 나머지 채운 값. 빈 값은 건너뛰고 핵심 값이 없으면 나머지가 첫 줄
    const from = (values: Record<string, string>) => (field: ApplyField) => values[field.id] ?? "";
    const office = sheetGroups("office", { region: "서울 성수동", industry: "카페", officeType: "address" }).known;
    assert.deepEqual(summaryLines(office, from({ region: "서울 성수동", industry: "카페", officeType: "비상주 사무실(주소만)" })), { head: "서울 성수동 · 비상주 사무실(주소만)", rest: "카페" });
    assert.deepEqual(summaryLines(office, from({ region: " 서울\n성수동 ", industry: " ", officeType: "" })), { head: "서울 성수동", rest: "" });
    assert.deepEqual(summaryLines(office, from({ industry: "카페" })), { head: "카페", rest: "" }, "핵심 값이 비면 나머지가 첫 줄");
    assert.deepEqual(summaryLines(office, from({})), { head: "", rest: "" });
    const tax = sheetGroups("tax", { region: "서울 강남구", want: "bookkeeping", sales: "unknown", memo: "기장 맡기고 싶어요" }).known;
    assert.deepEqual(summaryLines(tax, from({ region: "서울 강남구", want: "기장", sales: "모름", memo: "기장 맡기고 싶어요" })), { head: "서울 강남구 · 기장", rest: "모름 · 기장 맡기고 싶어요" });
    // 핵심 값 칸은 대화에서 채우는 칸이고, 카드에서 굵게 보이는 값(data/talk/card-text.json emphasis.apply.pairs)은 요약 상자에서도 첫 줄이다
    assert.deepEqual(APPLY_FIELDS.filter((field) => field.head).map((field) => field.id), ["region", "officeType", "officePick", "want"]);
    assert.ok(APPLY_FIELDS.filter((field) => field.head).every((field) => field.fromChat));
    for (const id of (JSON.parse(read("data/talk/card-text.json")) as { emphasis: { apply: { pairs: string[] } } }).emphasis.apply.pairs) assert.equal(findField(id)?.head, true, `${id}: 카드에서 굵은 값은 요약 첫 줄`);
    // 화면(소스 대조) — 묶음은 표에서 받고, 그 셋을 그대로 그린다: 입력칸을 그리는 곳은 세 묶음뿐
    const sheet = code("app/plan/talk/TalkApply.tsx");
    assert.match(sheet, /const groups = sheetGroups\(card\.apply, card\.prefill\);/);
    assert.equal((sheet.match(/\.map\(input\)/g) ?? []).length, 3, "입력칸을 그리는 곳은 세 묶음뿐");
    // ㉠ 요약 상자 — 채운 칸이 있을 때만 · 두 줄은 표의 함수에서 · [바꾸기]를 눌러 펼쳤을 때만 그 칸들이 입력칸
    assert.match(sheet, /summaryLines\(groups\.known, /);
    assert.match(sheet, /\{groups\.known\.length \? <details [^>]*open=\{edit\}[^>]*data-apply-group="known">/);
    assert.match(sheet, /<summary [^>]*aria-expanded=\{edit\}[^>]*data-apply-change="">/);
    assert.match(sheet, /\{edit \? <div [^>]*>\{groups\.known\.map\(input\)\}<\/div> : null\}/);
    // ㉡ 늘 보이는 입력칸 = 필수 칸
    assert.match(sheet, /<section [^>]*data-apply-group="must">\{groups\.must\.map\(input\)\}<\/section>/);
    // ㉢ 나머지 = 접힌 '더 적어 두기 · 선택' — 펼쳤을 때만 그린다
    assert.match(sheet, /\{groups\.more\.length \? <details [^>]*open=\{more\}[^>]*data-apply-group="more">/);
    assert.match(sheet, /<summary [^>]*aria-expanded=\{more\}[^>]*data-apply-more="">/);
    assert.match(sheet, /tr\("apply\.sheet\.more"\)/);
    assert.match(sheet, /\{more \? <div [^>]*>\{groups\.more\.map\(input\)\}<\/div> : null\}/);
    assert.match(sheet, /const \[edit, setEdit\] = useState\(false\);/, "요약 상자는 접힌 채 연다");
    assert.match(sheet, /const \[more, setMore\] = useState\(false\);/, "'더 적어 두기'는 접힌 채 연다");
    // ㉣ 접힌 묶음 안 칸에 잘못이 있으면 그 묶음을 저절로 펼친다(화면 검증 · 서버 답 둘 다 같은 길)
    assert.match(sheet, /if \(groups\.known\.some\(\(field\) => bad\[field\.id\]\)\) setEdit\(true\);/);
    assert.match(sheet, /if \(groups\.more\.some\(\(field\) => bad\[field\.id\]\)\) setMore\(true\);/);
    assert.match(sheet, /if \(checked\.code === "fields"\) \{ setErrors\(checked\.fields\); reveal\(checked\.fields\); \}/, "화면 검증에서 걸린 칸을 펼친다");
    // 서버 답에서 걸린 칸도 같은 길로 펼친다 — 서버 답은 표(lib/apply/refusal.ts)가 읽어 이 시트의 칸만 골라 준다(이 시트의 칸은 하나도 빠뜨리지 않는다 · 규칙 15)
    assert.match(sheet, /const shown = refusalShown\(\{ code: reply\.error\?\.code, wrong: reply\.error\?\.fields, sheetFields: fields\.map\(\(field\) => field\.id\), allAgreed: all \}\);\s*if \(Object\.keys\(shown\.marked\)\.length\) \{ setErrors\(shown\.marked\); reveal\(shown\.marked\); \}/, "서버 답에서 걸린 칸을 펼친다");
    // 커서는 표 순서로 첫 잘못 칸에 — 펼쳐 그린 뒤, 시트 가운데로 옮겨서(아래에 붙은 단추에 가리지 않게 · 화면 규칙 scripts/ui-rules.d/apply-sheet-simple.mjs ⑦ 이 실제 화면에서 잰다)
    assert.match(sheet, /cursor\.current = fields\.find\(\(field\) => bad\[field\.id\]\)\?\.id \?\? "";/, "커서 = 표 순서로 첫 잘못 칸");
    assert.match(sheet, /field\?\.focus\(\);\s*field\?\.scrollIntoView\(\{ block: "center" \}\);/, "커서를 둔 칸을 시트 가운데로");
    // 새 글 · 고친 글은 다섯 언어 모두 · 안 쓰게 된 열쇠는 없다
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      const table = catalog as Record<string, string>;
      for (const key of ["apply.sheet.change", "apply.sheet.more", "apply.sheet.agreeAll", "apply.sheet.view", "apply.sheet.back", "apply.sheet.confirm", "apply.office.first", "apply.office.note", "apply.tax.first", "apply.done.line"]) assert.ok(table[key], `${locale}: ${key}`);
      for (const key of ["apply.sheet.check", "apply.sheet.mine"]) assert.equal(table[key], undefined, `${locale}: 안 쓰는 열쇠 ${key}`);
    }
    for (const key of Object.keys(ko).filter((name) => name.startsWith("apply.sheet."))) assert.ok(sheet.includes(`"${key}"`), `${key}: 시트가 쓴다`);
    assert.ok(sheet.includes('tr("apply.done.line")'), "끝난 화면의 연락 약속 줄");
    /*
     * 안내 글은 폼(입력 화면)에 두지 않는다 — [신청하기]를 누른 뒤의 확인 걸음에 있다
     * (2026-12-22 사장님: 저런 문구는 신청하기를 누르면 확인 단추에 있어야지 · 쓸데없이 텍스트가 많다. 화면에서 재는 것은 scripts/ui-rules.d/apply-sheet-simple.mjs ⑪ · ⑫)
     *   폼: 동의 줄 다음이 바로 [신청하기]. [신청하기]는 값만 본다 — 서버로 가지 않는다
     *   확인 걸음: 안내 문단(갈래마다 표 CONFIRM_NOTES · 한 문단에 한 문장) + [뒤로] · [확인]. 서버로 가는 것은 [확인]뿐
     *   갈래마다 첫 문단 apply.<갈래>.first — 누가 먼저 받아(보고) 언제 연락하는지. 다섯 언어 모두 서비스 이름과 연락 약속 날수(APPLY_CONTACT_DAYS). 끝난 화면의 줄(apply.done.line)도 같은 날수
     */
    const kinds = [...new Set(APPLY_FIELDS.flatMap((field) => field.kinds))];
    const BRAND: Record<string, string> = { ko: "오늘창업" };
    const notesBody = /const CONFIRM_NOTES: Record<ApplyKind, readonly MessageKey\[\]> = \{([\s\S]*?)\n\};/.exec(sheet)?.[1] ?? "";
    const notes = Object.fromEntries([...notesBody.matchAll(/(\w+): \[([^\]]*)\]/g)].map(([, kind, keys]) => [kind!, [...keys!.matchAll(/"([^"]+)"/g)].map((hit) => hit[1]!)])) as Record<string, string[]>;
    assert.deepEqual(Object.keys(notes).sort(), [...kinds].sort(), "확인 걸음의 안내 표(CONFIRM_NOTES) = 신청 갈래 전부");
    for (const kind of kinds) {
      assert.equal(notes[kind]![0], `apply.${kind}.first`, `${kind}: 첫 문단 = 누가 먼저 · 언제 연락하는지`);
      for (const key of notes[kind]!) {
        for (const [locale, catalog] of Object.entries(CATALOGS)) assert.ok((catalog as Record<string, string>)[key], `${locale}: ${key}`);
        const text = ko[key as keyof typeof ko] as string;
        assert.equal((text.match(/[.!?]/g) ?? []).length, 1, `${key}: 한 문단에 한 문장 — "${text}"`);
        assert.ok(/[.]$/.test(text), `${key}: 문장으로 끝난다`);
      }
    }
    assert.ok(["apply.tax.guard", "apply.tax.free"].every((key) => notes.tax!.includes(key)), "세무사 안내 두 줄(고르기 전에는 넘기지 않음 · 받는 돈 없음)은 확인 걸음에 그대로");
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      const table = catalog as Record<string, string>;
      for (const kind of kinds) {
        const text = table[`apply.${kind}.first`] ?? "";
        assert.ok(text.includes(BRAND[locale] ?? "Oneul Start"), `${locale} apply.${kind}.first: 신청을 먼저 받는 곳(서비스 이름)이 없다 — "${text}"`);
        assert.ok(text.includes(String(APPLY_CONTACT_DAYS)), `${locale} apply.${kind}.first: 연락 약속 날수(${APPLY_CONTACT_DAYS})가 없다`);
      }
      assert.ok((table["apply.done.line"] ?? "").includes(String(APPLY_CONTACT_DAYS)), `${locale} apply.done.line: 연락 약속 날수(${APPLY_CONTACT_DAYS})가 없다`);
    }
    // 안내 묶음은 시트에 한 번, 확인 걸음 안에만 — 폼(own.sheet) 쪽에는 없다
    const confirmAt = sheet.indexOf('data-apply-step="confirm"'), formAt = sheet.indexOf('<div className={own.sheet} data-apply-step="form">'), noteAt = sheet.indexOf("data-apply-note");
    assert.ok(confirmAt > 0 && formAt > confirmAt, "시트는 두 걸음 — 확인 · 폼");
    assert.equal((sheet.match(/data-apply-note/g) ?? []).length, 1, "안내 묶음은 한 번");
    assert.ok(noteAt > confirmAt && noteAt < formAt, "안내 묶음은 확인 걸음 안에(폼에는 없다)");
    assert.match(sheet.slice(confirmAt, formAt), /\{CONFIRM_NOTES\[card\.apply\]\.map\(\(key\) => <p key=\{key\}>\{tr\(key\)\}<\/p>\)\}/, "확인 걸음의 문단 = 표 그대로");
    // [신청하기]는 값만 본다 · 서버로 가는 것은 확인 걸음의 [확인]뿐
    assert.match(sheet.slice(formAt), /<TalkPill onClick=\{review\} data-apply-submit="">\{tr\("apply\.submit"\)\}<\/TalkPill>/, "[신청하기] = 값 보기(review)");
    assert.match(sheet.slice(confirmAt, formAt), /<TalkPill tone="soft" size="half" disabled=\{busy\} onClick=\{\(\) => setConfirm\(false\)\} data-apply-back="">\{tr\("apply\.sheet\.back"\)\}<\/TalkPill>/, "[뒤로] = 폼으로");
    assert.match(sheet.slice(confirmAt, formAt), /<TalkPill size="half" loading=\{busy\} onClick=\{\(\) => void send\(\)\} data-apply-confirm="">/, "[확인] = 내기(send)");
    const reviewAt = sheet.indexOf("const review = () => {"), sendAt = sheet.indexOf("const send = async () => {"), postAt = sheet.indexOf('fetch("/api/apply", { method: "POST"');
    assert.ok(reviewAt > 0 && sendAt > reviewAt, "값 보기(review) · 내기(send)가 따로 있다");
    assert.equal((sheet.match(/fetch\("\/api\/apply", \{ method: "POST"/g) ?? []).length, 1, "서버로 내는 곳은 하나");
    assert.ok(postAt > sendAt, "서버로 내는 것은 send 안에서만(review 는 가지 않는다)");
    assert.equal((sheet.match(/setConfirm\(true\)/g) ?? []).length, 1, "확인 걸음으로 가는 길은 하나(값이 맞을 때)");
    assert.ok(sheet.indexOf("setConfirm(true)") > reviewAt && sheet.indexOf("setConfirm(true)") < sendAt, "확인 걸음은 review 가 연다");
    // 펼친 동의의 자세한 글은 문장마다 줄을 나눠 그린다 — 글은 그대로(잠금 표), 줄만
    assert.match(sheet, /const sentences = \(text: string\) => text\.replace\(/, "문장마다 줄을 나누는 길");
  });

  await rule("14) 잘못 표시는 꼬리표 — 칸 이름 옆 낱말 하나(문장 아님 · 칸 아래 글 없음) · 빠진 동의도 같은 꼬리표로 한 번에 · 단추 위 한 줄은 서버가 못 받았을 때만", async () => {
    // 2026-12-22 사장님: "꼭 넣어주세요가 아니라 필수 이렇게 뜨는 게 맞지 않나? AI 말투고 밑에 꼭 입력해주세요가 두 번이나 뜨는 게 UI/UX 가 난잡해. 동의 아래에는 왜 또 경고가 뜨는 거야"
    const sheet = read("app/plan/talk/TalkApply.tsx");
    const kinds = [...(read("lib/apply/domain.ts").match(/export type ApplyFieldError = ([^;]+);/)?.[1] ?? "").matchAll(/"([a-z]+)"/g)].map((hit) => hit[1]!);
    assert.ok(kinds.length >= 5 && kinds.includes("required"), "칸 잘못 종류를 읽지 못했다");
    // 꼬리표 = 낱말. 글자 수 위(한국어 위는 화면 규칙 apply-sheet-simple 의 TAG_MAX 와 같다) · 문장 끝 · 부탁 꼴 금지
    const LIMIT: Record<string, number> = { ko: 24, ja: 24, zh: 16, en: 44, vi: 48 };
    const SENTENCE: Record<string, RegExp> = { ko: /(세요|어요|아요|해요|예요|이에요|니다)$|[.!]$/, ja: /(ください|です|ます|ません)$|[。!]$/, zh: /^请|[。!]$/, en: /^please\b|[.!]$/i, vi: /^vui lòng|[.!]$/i };
    assert.deepEqual(Object.keys(CATALOGS).sort(), Object.keys(LIMIT).sort(), "언어 수가 달라졌다 — 꼬리표 기준을 그 언어에도");
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      const table = catalog as Record<string, string>;
      for (const kind of kinds) {
        const text = table[`apply.err.${kind}`];
        assert.ok(text, `${locale}: apply.err.${kind}`);
        assert.ok([...text].length <= LIMIT[locale]!, `${locale}: 잘못 꼬리표 '${text}'가 길다(${LIMIT[locale]}자 안)`);
        assert.ok(!SENTENCE[locale]!.test(text), `${locale}: 잘못 꼬리표 '${text}'가 문장이다 — 낱말로`);
      }
      // 칸 · 동의 표시가 이미 말한 것을 단추 위에서 또 말하던 두 줄은 없다
      for (const gone of ["apply.err.fields", "apply.err.consent"]) assert.ok(!(gone in table), `${locale}: ${gone} 가 남아 있다`);
      for (const kept of ["apply.err.failed", "apply.err.daily"]) assert.ok(table[kept], `${locale}: ${kept}`);
    }
    assert.equal((CATALOGS.ko as Record<string, string>)["apply.err.required"], "필수");
    assert.equal(new RegExp(`const TAG_MAX = ${LIMIT.ko};`).test(read("scripts/ui-rules.d/apply-sheet-simple.mjs")), true, "화면 규칙의 꼬리표 글자 수 위가 다르다");
    // 칸 — 이름 옆 꼬리표 하나. 칸 아래 오류 줄(앱 공통 FieldError)은 쓰지 않는다. 칸은 꼬리표를 설명으로 잇는다(화면 낭독)
    assert.ok(!/\bFieldError\b/.test(sheet), "신청서 시트가 칸 아래 오류 줄을 쓴다");
    assert.match(sheet, /<div className=\{own\.name\}><FieldLabel htmlFor=\{id\}>\{tr\(`apply\.f\.\$\{field\.id\}` as MessageKey\)\}<\/FieldLabel>\{error \? <span id=\{`\$\{id\}-error`\} className=\{own\.bad\} data-apply-bad=\{field\.id\}>\{tr\(`apply\.err\.\$\{error\}` as MessageKey\)\}<\/span> : null\}<\/div>/, "칸 이름 옆 꼬리표");
    assert.match(sheet, /"aria-invalid": error \? true : undefined, "aria-describedby": error \? `\$\{id\}-error` : undefined/, "칸은 꼬리표를 설명으로 잇는다");
    // 동의 — 같은 꼬리표(필수). 빠진 것은 칸 잘못과 함께 한 번에 표시하고, 동의만 빠졌으면 커서를 [모두 동의]에 둔다
    assert.match(sheet, /\{noAgree \? <span id=\{agreeBad\} className=\{own\.bad\} aria-hidden="true" data-apply-bad="consent">\{tr\("apply\.err\.required"\)\}<\/span> : null\}/, "동의 줄의 꼬리표 = 필수(체크의 이름에서는 숨긴다)");
    // 화면 낭독이 '필수'를 두 번 읽지 않는다(2026-12-22 다른 모델 대조) — 동의 꼬리표는 [모두 동의] <label> 안에 있어 체크의 이름에도 들어간다. 이름에서는 숨기고(aria-hidden) 설명(aria-describedby)으로만 잇는다.
    //   칸의 꼬리표는 <label>(FieldLabel) 밖 — 이름 뒤에 놓여 설명으로 한 번만 읽힌다(숨기지 않는다)
    const allAt = sheet.indexOf("<label className={own.all}"), allEnd = sheet.indexOf("</label>", allAt), consentTagAt = sheet.indexOf('data-apply-bad="consent"');
    assert.ok(allAt > 0 && consentTagAt > allAt && consentTagAt < allEnd, "동의 꼬리표는 [모두 동의] <label> 안에 있다");
    assert.match(read("components/app-field.tsx"), /export function FieldLabel\([^)]*\) \{\s*return <label /, "칸 이름표(FieldLabel)는 <label>");
    assert.match(sheet, /<\/FieldLabel>\{error \? <span id=\{`\$\{id\}-error`\} className=\{own\.bad\} data-apply-bad=\{field\.id\}>/, "칸의 꼬리표는 <label> 밖(이름 뒤) · 숨기지 않는다");
    const cell = sheet.slice(sheet.indexOf("const input = (field: ApplyField) => {"), sheet.indexOf("const done = Boolean(mine);"));
    assert.ok(cell.includes("data-apply-bad={field.id}") && !/<label\b/.test(cell) && (cell.match(/<FieldLabel\b/g) ?? []).length === 1 && (cell.match(/<\/FieldLabel>/g) ?? []).length === 1 && cell.indexOf("</FieldLabel>") < cell.indexOf("data-apply-bad={field.id}"), "칸 하나에 이름표는 하나뿐이고, 꼬리표는 그 이름표가 닫힌 뒤에 있다(다른 <label>이 감싸지 않는다)");
    assert.equal((sheet.match(/aria-hidden="true" data-apply-bad=/g) ?? []).length, 1, "이름에서 숨기는 꼬리표는 동의 줄 하나뿐(칸의 꼬리표는 숨기지 않는다)");
    assert.match(sheet, /aria-invalid=\{noAgree \? true : undefined\} aria-describedby=\{noAgree \? agreeBad : undefined\} data-apply-consent-all=""/, "[모두 동의] 체크는 꼬리표를 설명으로 잇는다");
    assert.match(sheet, /const noAgree = lack && !all;/, "동의 꼬리표는 동의가 빠진 동안만");
    assert.match(sheet, /const valid = \(\) => \{\s*const checked = checkApply\(card\.apply, values, agree, new Date\(\)\);\s*if \(checked\.ok\) return checked\.values;\s*setLack\(!all\);\s*if \(checked\.code === "fields"\) \{ setErrors\(checked\.fields\); reveal\(checked\.fields\); \}\s*else if \(checked\.code === "consent"\) agreeBox\.current\?\.focus\(\);\s*return null;\s*\};/, "빠진 것은 한 번에 표시 — 값이 틀려서는 단추 위 한 줄을 세우지 않는다");
    // 단추 위 한 줄 — 폼에 표시할 자리가 없는 까닭(하루 한도 · 서버가 못 받음)뿐. 세우는 곳은 서버 답을 읽는 한 곳
    const whys = [...sheet.matchAll(/setWhy\(([^;]*)\);/g)].map((hit) => hit[1]!).filter((arg) => arg !== '""');
    assert.equal(whys.length, 1, `단추 위 한 줄을 세우는 곳이 ${whys.length}곳이다(서버 답을 읽는 한 곳)`);
    assert.ok(whys[0]!.includes('tr("apply.err.daily")') && whys[0]!.includes('tr("apply.err.failed")') && !/apply\.err\.(fields|consent)/.test(sheet), "단추 위 한 줄은 하루 한도 · 실패뿐");
    // 그 글은 표(lib/apply/refusal.ts)가 정한 종류에서만 고른다 — 다른 글을 세울 길이 없다(종류가 없으면 빈 줄)
    assert.equal(whys[0], 'shown.line === "daily" ? tr("apply.err.daily") : shown.line === "failed" ? tr("apply.err.failed") : ""', "단추 위 한 줄의 글은 표가 정한 종류(하루 한도 · 받지 못함)에서만");
    const sendAt = sheet.indexOf("const send = async () => {"), postAt = sheet.indexOf('fetch("/api/apply", { method: "POST"');
    assert.ok(sendAt > 0 && postAt > sendAt && sheet.indexOf("setWhy(shown.line") > postAt, "단추 위 한 줄은 서버 답 뒤에만(내기 안에서, 서버로 보낸 다음)");
  });

  await rule("15) 서버가 거절하면 폼에 보이는 까닭이 늘 하나 이상 · 같은 까닭을 두 번 말하지 않는다 — 꼬리표를 붙일 자리가 없으면 단추 위 한 줄 · 그 한 줄은 시트를 닫을 때 지운다(다시 열 때 지우지 않는다)", () => {
    // 2026-12-22 다른 모델 대조가 짚은 틈 둘 — ① 서버가 이 시트에 없는 칸을 잘못이라고 답하면(앱과 서버의 칸 표가 배포 사이에 어긋난 때) 꼬리표도 단추 위 한 줄도 없이 폼으로 돌아왔다
    //   ② [확인]을 누르고 답이 오기 전에 시트를 닫으면, 다시 열 때 실패 까닭이 지워졌다. 화면에서 눌러 재는 쪽은 scripts/ui-rules.d/apply-sheet-simple.mjs ⑭ · ⑮
    //   같은 틈의 쌍둥이 — 서버가 이 시트의 칸에 앱이 모르는 잘못 종류를 답하면(앱과 서버의 종류 표가 어긋난 때) 그 꼬리표에는 글이 없다(빈 꼬리표 = 보이는 까닭이 아니다)
    type Line = "daily" | "failed" | null;
    const OUT = "__not_in_this_sheet__";
    // 앱이 꼬리표 글을 가진 잘못 종류(규칙 14 가 종류마다 글을 본다) · 앱이 모르는 종류(지어낸 값)
    const KINDS = [...(read("lib/apply/domain.ts").match(/export type ApplyFieldError = ([^;]+);/)?.[1] ?? "").matchAll(/"([a-z]+)"/g)].map((hit) => hit[1] as ApplyFieldError);
    const NEW_KIND = "brand_new" as ApplyFieldError;
    assert.ok(KINDS.length >= 5 && KINDS.includes("required") && !KINDS.includes(NEW_KIND), "칸 잘못 종류를 읽지 못했다");
    for (const kind of KINDS) assert.ok((ko as Record<string, string>)[`apply.err.${kind}`], `apply.err.${kind}: 꼬리표 글이 없다`);
    assert.equal((ko as Record<string, string>)[`apply.err.${NEW_KIND}`], undefined, "지어낸 종류에 꼬리표 글이 있다");
    for (const kind of APPLY_KINDS) {
      const sheetFields = fieldsFor(kind).map((field) => field.id);
      const first = sheetFields[0]!, last = sheetFields.at(-1)!;
      assert.ok(sheetFields.length >= 2 && !sheetFields.includes(OUT), `${kind}: 칸 표를 읽지 못했다`);
      // 서버 답 → 꼬리표가 붙는 칸 · 단추 위 한 줄[동의를 다 했을 때, 동의가 빠져 있을 때]
      const ROWS: { name: string; code?: string; wrong?: Record<string, ApplyFieldError>; marked: string[]; line: [Line, Line] }[] = [
        { name: "칸 — 이 시트의 칸", code: "fields", wrong: { [first]: "required" }, marked: [first], line: [null, null] },
        { name: "칸 — 접힌 묶음의 칸", code: "fields", wrong: { [last]: "length" }, marked: [last], line: [null, null] },
        { name: "칸 — 이 시트에 없는 칸뿐(앱 · 서버 칸 표가 어긋난 때)", code: "fields", wrong: { [OUT]: "required" }, marked: [], line: ["failed", "failed"] },
        { name: "칸 — 있는 칸 + 없는 칸", code: "fields", wrong: { [OUT]: "option", [first]: "phone" }, marked: [first], line: [null, null] },
        { name: "칸 — 이 시트의 칸인데 앱이 모르는 잘못 종류(앱 · 서버 종류 표가 어긋난 때)", code: "fields", wrong: { [first]: NEW_KIND }, marked: [], line: ["failed", "failed"] },
        { name: "칸 — 아는 종류 + 모르는 종류", code: "fields", wrong: { [first]: NEW_KIND, [last]: "length" }, marked: [last], line: [null, null] },
        { name: "칸 — 빈 표", code: "fields", wrong: {}, marked: [], line: ["failed", "failed"] },
        { name: "칸 — 표 없음", code: "fields", marked: [], line: ["failed", "failed"] },
        { name: "동의", code: "consent", marked: [], line: ["failed", null] },
        { name: "하루 한도", code: "daily_limit", marked: [], line: ["daily", "daily"] },
        { name: "받지 못함", code: "failed", marked: [], line: ["failed", "failed"] },
        { name: "모르는 코드", code: "something_new", marked: [], line: ["failed", "failed"] },
        { name: "코드 없음(네트워크 · 깨진 답)", marked: [], line: ["failed", "failed"] },
      ];
      // 타입에 있는 종류는 하나도 빠짐없이 꼬리표가 된다(표가 타입보다 좁지 않다)
      for (const kind of KINDS) assert.deepEqual(refusalShown({ code: "fields", wrong: { [last]: kind }, sheetFields, allAgreed: true }), { marked: { [last]: kind }, lack: false, line: null }, `${kind}: ${kind} 종류의 칸 잘못이 꼬리표가 되지 않는다`);
      for (const row of ROWS) for (const [at, allAgreed] of [true, false].entries()) {
        const shown = refusalShown({ code: row.code, wrong: row.wrong, sheetFields, allAgreed });
        const label = `${kind} · ${row.name} · 동의 ${allAgreed ? "다 함" : "빠짐"}`;
        assert.deepEqual(Object.keys(shown.marked), row.marked, `${label}: 꼬리표가 붙는 칸`);
        assert.equal(shown.line, row.line[at], `${label}: 단추 위 한 줄`);
        assert.equal(shown.lack, row.code === "consent", `${label}: 동의 꼬리표는 서버가 동의라고 답했을 때만`);
      }
      // 어떤 답이 와도(코드 × 칸 표 × 동의) — 보이는 까닭 ≥ 1 · 이 시트에 없는 칸은 표시하지 않고 있는 칸은 빠뜨리지 않는다 · 꼬리표가 말한 까닭을 단추 위에서 또 말하지 않는다
      const CODES = ["fields", "consent", "daily_limit", "failed", "something_new", "", undefined];
      const WRONGS: (Record<string, ApplyFieldError> | undefined)[] = [undefined, {}, { [first]: "required" }, { [last]: "length" }, { [OUT]: "required" }, { [OUT]: "option", [first]: "phone", [last]: "date" }, { [first]: NEW_KIND }, { [first]: NEW_KIND, [last]: "private", [OUT]: NEW_KIND }];
      for (const code of CODES) for (const wrong of WRONGS) for (const allAgreed of [true, false]) {
        const shown = refusalShown({ code, wrong, sheetFields, allAgreed });
        const label = `${kind} · 코드 ${code ?? "없음"} · 칸 표 ${JSON.stringify(wrong ?? null)} · 동의 ${allAgreed ? "다 함" : "빠짐"}`;
        const fieldTags = Object.keys(shown.marked).length, consentTag = shown.lack && !allAgreed ? 1 : 0;
        assert.ok(fieldTags + consentTag + (shown.line ? 1 : 0) >= 1, `${label}: 폼에 보이는 까닭이 없다(꼬리표 0 · 단추 위 한 줄 없음)`);
        // 꼬리표 = 이 시트의 칸 가운데, 서버가 앱이 아는 종류로 잘못이라고 한 칸 그대로(없는 칸 · 글 없는 종류는 표시하지 않고, 나머지는 하나도 빠뜨리지 않는다)
        assert.deepEqual(shown.marked, Object.fromEntries(sheetFields.filter((id) => wrong?.[id] && KINDS.includes(wrong[id]!)).map((id) => [id, wrong![id]])), `${label}: 꼬리표는 이 시트의 칸 가운데 서버가 (앱이 아는 종류로) 잘못이라고 한 칸 그대로`);
        for (const kind of Object.values(shown.marked)) assert.ok((ko as Record<string, string>)[`apply.err.${kind}`], `${label}: 글 없는 꼬리표(${kind})를 붙인다`);
        if ((code === "fields" && fieldTags) || (code === "consent" && consentTag)) assert.equal(shown.line, null, `${label}: 꼬리표가 말한 까닭을 단추 위에서 또 말한다`);
        if (code === "daily_limit") assert.equal(shown.line, "daily", `${label}: 하루 한도는 늘 그 한 줄`);
      }
    }
    // 화면이 그 표를 쓴다 — 서버 답을 읽는 곳은 send 한 곳, 단추 위 한 줄을 세우는 곳도 그 한 곳(글은 표가 정한 두 가지뿐)
    const sheet = code("app/plan/talk/TalkApply.tsx");
    const sendAt = sheet.indexOf("const send = async () => {"), postAt = sheet.indexOf('fetch("/api/apply", { method: "POST"'), inputAt = sheet.indexOf("const input = (field: ApplyField) => {");
    assert.ok(sendAt > 0 && postAt > sendAt && inputAt > postAt, "내기(send)를 찾지 못했다");
    const after = sheet.slice(postAt, inputAt);
    assert.equal((sheet.match(/refusalShown\(/g) ?? []).length, 1, "서버의 거절을 읽는 곳은 한 곳");
    assert.match(after, /const shown = refusalShown\(\{ code: reply\.error\?\.code, wrong: reply\.error\?\.fields, sheetFields: fields\.map\(\(field\) => field\.id\), allAgreed: all \}\);/, "send 가 서버 답을 표(refusalShown)에 넘긴다 — 이 시트의 칸 · 지금 동의와 함께");
    assert.match(after, /if \(Object\.keys\(shown\.marked\)\.length\) \{ setErrors\(shown\.marked\); reveal\(shown\.marked\); \}\s*if \(shown\.lack\) setLack\(true\);\s*setWhy\(shown\.line === "daily" \? tr\("apply\.err\.daily"\) : shown\.line === "failed" \? tr\("apply\.err\.failed"\) : ""\);/, "표가 준 대로 — 칸 꼬리표 · 동의 꼬리표 · 단추 위 한 줄");
    const whys = [...sheet.matchAll(/setWhy\(([^;]*)\);/g)].filter((hit) => hit[1] !== '""');
    assert.equal(whys.length, 1, `단추 위 한 줄을 세우는 곳이 ${whys.length}곳이다(서버 답을 읽는 한 곳)`);
    assert.ok(whys[0]!.index! > postAt && whys[0]!.index! < inputAt, "단추 위 한 줄은 서버 답을 읽은 뒤에만 선다");
    // 그 한 줄은 손님이 시트를 닫을 때 지운다. [신청서 열기]는 지우지 않는다 — 답이 오기 전에 닫았어도, 다시 열면 그 까닭이 보인다
    assert.match(sheet, /onClick=\{\(\) => \{ setConfirm\(false\); setOpen\(true\); \}\} data-apply-open=""/, "[신청서 열기]가 까닭 한 줄을 지운다 — 닫힌 동안 온 실패 까닭이 사라진다");
    assert.match(sheet, /<TalkSheet [^>]*onClose=\{\(\) => \{ setOpen\(false\); setConfirm\(false\); setWhy\(""\); \}\}>/, "까닭 한 줄은 시트를 닫을 때 지운다(한 번 본 줄이 다시 열 때 또 뜨지 않는다)");
  });

  if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\napply-request: all rules passed");
}

void main();
