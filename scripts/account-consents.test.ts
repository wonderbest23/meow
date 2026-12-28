import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/*
 * 내 계정(/plan/me) — 동의 표(종류 × 상태 × 바꾼 때)와 계정 정보 줄(2026-12-06).
 * 규칙: ① 표는 한곳(lib/consent/account-consents.ts) ② 끄면 그 동작이 실제로 멈춘다(종류마다 보내는 길을 직접 돌려 본다)
 *       ③ 동의 전에는 AI 에 아무것도 보내지 않는다 — 표의 AI 줄은 이미 있는 동의 길(안내를 보이는 카드)로만 켠다
 *       ④ 계정 정보는 가진 값만(없는 칸은 만들지 않는다) · 번호는 가린 값만 ⑤ '전문 보기'는 이미 있는 문서로만 ⑥ 광고 알림의 수신거부 길은 이 표로
 */
process.env.AUTH_PROJECT_SECRET ??= "test-secret-for-account-consents-0123";
const read = (path: string) => readFileSync(path, "utf8");
async function rule(name: string, body: () => void | Promise<void>) { await body(); console.log(`  ok ${name}`); }
const kst = (hour: number) => Date.parse(`2026-12-07T${String((hour + 15) % 24).padStart(2, "0")}:00:00Z`) + (hour < 9 ? 0 : -86_400_000);

async function main() {
  const { ACCOUNT_CONSENT_KINDS, MARKETING_CONSENT_LINE, accountInfoRows, adConsentFor, consentRows, memoryMarketingStore, readMarketingConsent, setMarketingConsent, marketingResultLine } = await import("../lib/consent/account-consents");

  await rule("1) 표 한곳 — 여섯 종류(필수 둘은 바꾸는 길 없음 · 선택 넷은 바꾸는 길과 멈추는 동작) · 화면과 서버가 이 표를 읽는다", () => {
    assert.deepEqual(ACCOUNT_CONSENT_KINDS.map((kind) => kind.id), ["terms", "privacy", "ai-transfer", "stage-alerts", "marketing", "homepage-photos"]); // 2026-12-17 홈페이지 AI 사진 구글 전송 동의 한 줄을 더했다(scripts/homepage-photo-consent.test.ts ⑦)
    for (const kind of ACCOUNT_CONSENT_KINDS) {
      if (kind.required) assert.ok(kind.change === null && kind.stops === null, `${kind.id}: 필수 동의는 끄는 길이 회원 탈퇴뿐이에요`);
      else assert.ok(kind.change && kind.stops, `${kind.id}: 선택 동의는 바꾸는 길과 끄면 멈추는 동작이 있어야 해요`);
    }
    const screen = read("components/account-consents/AccountConsents.tsx");
    assert.match(screen, /ACCOUNT_CONSENT_KINDS/, "화면이 표를 읽지 않아요");
    for (const kind of ACCOUNT_CONSENT_KINDS) assert.ok(!screen.includes(`"${kind.label}"`), `화면에 '${kind.label}' 글자를 직접 적었어요 — 표에서 읽어요`);
    assert.match(read("app/api/account/consents/route.ts"), /consentRows\(/, "서버가 표 줄을 만들지 않아요");
    // 화면 규칙(합성 미리보기 = 가짜 사진 엔진이 있어 사진이 열린 계정)은 사진 동의 줄까지 표 순서대로 보고, 처음엔 '동의 안 함'인지 본다(2026-12-18 #929)
    const screenRule = read("scripts/ui-rules.d/account-consents.mjs");
    assert.ok(screenRule.includes(`"ai-transfer,stage-alerts,marketing,homepage-photos"`), "화면 규칙이 사진 동의 줄(합성 미리보기에서 열림)을 표 순서에 넣지 않았어요");
    assert.match(screenRule, /data-consent-kind=homepage-photos[\s\S]{0,120}data-consent-state/, "화면 규칙이 사진 동의 줄의 처음 상태를 보지 않아요");
  });

  await rule("2) 전문 보기 — 이미 있는 문서 · 화면으로만(새 약관 글 없음) · 광고 수신은 줄 설명 한 줄", async () => {
    const docs = read("lib/platform-legal/tabs.ts");
    assert.match(read("app/plan/info/page.tsx"), /LEGAL_TABS/, "약관 화면이 문서 표(lib/platform-legal/tabs.ts)를 읽지 않아요");
    for (const kind of ACCOUNT_CONSENT_KINDS) {
      if (kind.doc === null) { assert.equal(kind.id, "marketing"); continue; }
      const doc = /^\/plan\/info\?doc=(\w+)$/.exec(kind.doc);
      if (doc) { assert.ok(docs.includes(`id: "${doc[1]}"`), `${kind.id}: 약관 화면에 ${doc[1]} 문서가 없어요`); continue; }
      const [path, hash] = kind.doc.split("#");
      const file = path === "/ai-notice" ? "app/ai-notice/page.tsx" : `app${path}/page.tsx`;
      assert.ok(existsSync(file), `${kind.id}: ${kind.doc} 화면이 없어요`);
      // #칸 — 그 화면(또는 그 화면이 그리는 부품 · 문서 자료)에 id 로 있어야 한다
      if (hash) {
        const { execFileSync } = await import("node:child_process");
        const owners = execFileSync("git", ["grep", "-l", "-E", `id(=|: )"${hash}"`, "--", "app", "components", "lib"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
        assert.ok(owners.length, `${kind.id}: #${hash} 칸이 없어요`);
      }
    }
    assert.ok(MARKETING_CONSENT_LINE.length < 60 && /끌 수 있어요/.test(MARKETING_CONSENT_LINE));
  });

  await rule("3) 광고 수신 — 기록 없음 = 받지 않음 · 켜면 보냄 · 끄면 광고 알림 꾸러미가 만들어지지 않음(보내는 길을 직접 돌림)", async () => {
    const { announcementMessage } = await import("../lib/push/notice-sync");
    const store = memoryMarketingStore();
    const ad = { kind: "ad" as const, title: "새 기능", body: "계획서 비교 기능이 생겼어요." };
    const sendNow = async () => announcementMessage(ad, { account: "acc", adConsent: await adConsentFor(store, "user-1"), now: kst(13) });
    assert.equal(await sendNow(), null, "동의 기록이 없는데 광고가 만들어졌어요");
    const on = await setMarketingConsent(store, "user-1", true, new Date("2026-12-06T03:00:00Z"));
    assert.deepEqual(on, { id: "marketing", agreed: true, at: "2026-12-06T03:00:00.000Z" });
    assert.ok(await sendNow(), "동의했는데 광고가 만들어지지 않아요");
    const off = await setMarketingConsent(store, "user-1", false, new Date("2026-12-07T03:00:00Z"));
    assert.equal(off?.agreed, false);
    assert.equal(await sendNow(), null, "광고 수신을 껐는데 광고 알림이 만들어져요");
    assert.equal(await adConsentFor(store, null), false, "로그인 안 한 손님에게 광고");
    assert.equal(await adConsentFor({ read: async () => { throw new Error("down"); }, write: async () => false }, "user-1"), false, "기록을 못 읽으면 보내지 않아요");
    assert.equal(await setMarketingConsent({ read: async () => null, write: async () => false }, "user-1", true, new Date()), null, "저장이 실패했는데 바뀐 척해요");
    // 모양이 틀린 기록은 '받지 않음'
    for (const bad of [null, {}, { marketing_consent: { agreed: "yes", changedAt: "2026-12-06" } }, { marketing_consent: { agreed: true } }]) assert.equal(readMarketingConsent(bad), null);
    assert.equal(marketingResultLine({ id: "marketing", agreed: false, at: "2026-12-07T03:00:00.000Z" }), "오늘창업 광고성 정보 수신 거부를 2026. 12. 7. 처리했어요.");
    // 실제 보내는 길이 이 기록을 읽는다 — 상수(true/false)로 두지 않는다
    const server = read("lib/push/server.ts");
    assert.match(server, /const adConsent = item\.kind === "ad" \? await adConsentFor\(marketingConsentStore\(\), userId\) : false;/, "광고 알림 보내기가 계정의 광고 수신 기록을 읽지 않아요");
    assert.doesNotMatch(server, /const adConsent = (true|false);/);
    // 광고 꾸러미(kind 'ad')는 announcementMessage 한 곳에서만 만든다
    const { execFileSync } = await import("node:child_process");
    const makers = execFileSync("git", ["grep", "-l", "-e", "kind: \"ad\"", "--", "lib", "app", "components"], { encoding: "utf8" }).trim().split("\n");
    assert.deepEqual(makers, ["lib/push/notice-sync.ts"], `광고 꾸러미를 다른 곳에서도 만들어요: ${makers.join(", ")}`);
  });

  await rule("4) 진행 단계 안내 문자 — 끄면 발송 목록에서 빠지고 발송이 그 계정에 닿지 않는다(보내는 길을 직접 돌림)", async () => {
    const { registerAlertContact, setAlertContactEnabled, listEnabledAlertContacts } = await import("../lib/notify/account-alert-contact");
    const { runJourneyAlerts } = await import("../lib/notify/journey-alerts");
    const owner = "owner-stage-1";
    await registerAlertContact(owner, { phone: "010-1234-5678", agreed: true }, new Date("2026-12-06T03:00:00Z"));
    const run = () => runJourneyAlerts({ sms: null, now: kst(13), send: async () => ({ ok: true }) as never, stagesFor: async () => [] });
    assert.ok((await listEnabledAlertContacts()).some((row) => row.ownerId === owner));
    assert.equal((await run()).contacts, 1);
    await setAlertContactEnabled(owner, false, new Date("2026-12-07T03:00:00Z"));
    assert.ok(!(await listEnabledAlertContacts()).some((row) => row.ownerId === owner), "껐는데 발송 목록에 남아 있어요");
    assert.equal((await run()).contacts, 0, "껐는데 발송이 그 계정을 봐요");
    assert.match(read("lib/notify/journey-alerts.ts"), /const contacts = await listEnabledAlertContacts\(\);/, "발송이 켜 둔 목록을 읽지 않아요");
    // 표 줄 — 끈 때가 '바꾼 때'
    const rows = consentRows({ signup: null, ai: { agreed: false, agreedAt: null }, alerts: { agreedAt: "2026-12-06T03:00:00Z", disabledAt: "2026-12-07T03:00:00Z" }, marketing: null });
    assert.deepEqual(rows.find((row) => row.id === "stage-alerts"), { id: "stage-alerts", agreed: false, at: "2026-12-07T03:00:00.000Z", registered: true });
  });

  await rule("5) AI 국외 이전 — 끄면 AI 길이 서버 문에서 막힌다 · 표의 AI 줄은 안내 카드로만 켠다(동의 전에는 AI 에 아무것도 보내지 않는다)", async () => {
    const { aiConsentBlocks, GUEST_COOKIE_NAME } = await import("../lib/consent/ai-consent-gate");
    const { AI_CONSENT_COOKIE } = await import("../lib/consent/ai-routes");
    const { memoryConsentStore, agreeConsent, withdrawConsent, consentStatus } = await import("../lib/consent/ai-consent-service");
    const env = { NODE_ENV: "production", AUTH_PROJECT_SECRET: process.env.AUTH_PROJECT_SECRET } as Record<string, string | undefined>;
    const store = memoryConsentStore();
    // 이 기기의 손님 쿠키로 판정한다(계정이면 u:… — 같은 서명 규칙, scripts/ai-transfer-consent.test.ts 가 계정 쪽을 돈다)
    const who = { subject: "g:guest-token-consents", userId: "user-ai" };
    const version = (await consentStatus(who, undefined, store, env)).status.version;
    const agreed = await agreeConsent(who, version, store, new Date("2026-12-06T03:00:00Z"), env);
    assert.ok(agreed.ok);
    const jar = (consent: string | undefined) => (name: string) => ({ [GUEST_COOKIE_NAME]: "guest-token-consents", ...(consent ? { [AI_CONSENT_COOKIE]: consent } : {}) } as Record<string, string>)[name];
    const talk = (consent: string | undefined) => aiConsentBlocks({ pathname: "/api/talk", method: "POST", cookie: jar(consent) }, env);
    assert.equal(await talk(agreed.ok ? agreed.setCookie : undefined), false, "동의했는데 AI 대화 길이 막혀요");
    // 끄기 = 기존 철회 길(DELETE /api/consent/ai: 계정 기록을 지우고 쿠키를 지운다)
    const withdrawn = await withdrawConsent(who, store);
    assert.equal(withdrawn.accountCleared, true);
    assert.equal((await consentStatus(who, undefined, store, env)).status.agreed, false, "철회했는데 계정 기록으로 다시 동의가 돼요");
    assert.equal(await talk(undefined), true, "철회 뒤 AI 대화 길이 열려 있어요");
    const screen = read("components/account-consents/AccountConsents.tsx");
    assert.ok(!screen.includes("/api/consent/ai"), "표가 AI 동의를 직접 보내요 — 안내 카드(AiConsentRow → 동의 카드)로만");
    const page = read("app/plan/me/page.tsx");
    assert.match(page, /<AccountConsents ai=\{<AiConsentRow \/>\} \/>/, "내 계정의 동의 표에 AI 줄(이미 있는 동의 카드 길)이 없어요");
  });

  await rule("6) 계정 정보 — 가진 값만 · 이메일은 이름이 아니다 · 번호는 가린 값만", () => {
    assert.deepEqual(accountInfoRows({ userMetadata: {}, email: "a@b.kr", alertPhoneMasked: null }), [], "없는 값으로 칸을 만들었어요");
    assert.deepEqual(accountInfoRows({ userMetadata: { full_name: "  김 오늘 " }, email: "a@b.kr", alertPhoneMasked: "010-••••-5678" }), [{ id: "name", label: "이름", value: "김 오늘" }, { id: "phone", label: "전화번호", value: "010-••••-5678" }]);
    assert.deepEqual(accountInfoRows({ userMetadata: { name: "a@b.kr" }, email: "a@b.kr", alertPhoneMasked: "01012345678" }), [], "이메일을 이름으로 · 가리지 않은 번호를 보여요");
    const route = read("app/api/account/consents/route.ts");
    assert.match(route, /maskAlertPhone\(/, "번호를 가리지 않고 보내요");
    assert.match(route, /getAuthenticatedUser\(\)/);
    assert.equal(route.match(/if \(!user\) return json\(LOGIN, 401\);/g)?.length, 2, "로그인 안 한 요청(읽기 · 바꾸기)에 답해요");
    const page = read("app/plan/me/page.tsx");
    for (const id of ["name", "phone"]) assert.match(page, new RegExp(`info\\.filter\\(\\(row\\) => row\\.id === "${id}"\\)\\.map\\(`), `계정 정보 '${id}' 줄을 그리지 않아요`);
    // 순서: 이름 → 이메일 → 전화번호(가진 값만)
    assert.ok(page.indexOf('row.id === "name"') < page.indexOf('title="이메일"') && page.indexOf('title="이메일"') < page.indexOf('row.id === "phone"'), "계정 정보 순서가 이름 · 이메일 · 전화번호가 아니에요");
  });

  await rule("7) 필수 동의 기록이 없으면 그 두 줄을 만들지 않는다 · 있으면 동의한 때", () => {
    const none = consentRows({ signup: null, ai: { agreed: false, agreedAt: null }, alerts: null, marketing: null });
    assert.deepEqual(none.map((row) => row.id), ["ai-transfer", "stage-alerts", "marketing"]);
    assert.deepEqual(none.find((row) => row.id === "stage-alerts"), { id: "stage-alerts", agreed: false, at: null, registered: false });
    const all = consentRows({ signup: { termsAgreed: true, privacyAgreed: true, agreedAt: "2026-11-01T00:00:00Z" }, ai: { agreed: true, agreedAt: "2026-12-06T03:00:00Z" }, alerts: null, marketing: { agreed: true, changedAt: "2026-12-06T04:00:00.000Z" } });
    assert.deepEqual(all.map((row) => [row.id, row.agreed, row.at]), [["terms", true, "2026-11-01T00:00:00.000Z"], ["privacy", true, "2026-11-01T00:00:00.000Z"], ["ai-transfer", true, "2026-12-06T03:00:00.000Z"], ["stage-alerts", false, null], ["marketing", true, "2026-12-06T04:00:00.000Z"]]);
  });

  await rule("8) 광고 알림의 수신거부 길 — 이 표가 있는 자리(내 계정 › 동의)로 간다", async () => {
    const { AD_UNSUBSCRIBE_PATH, AD_UNSUBSCRIBE_LINE } = await import("../lib/push/notice-sync");
    const { pushPath } = await import("../lib/push/web-push");
    assert.equal(AD_UNSUBSCRIBE_PATH, "/plan/me?to=consents");
    assert.equal(pushPath(AD_UNSUBSCRIBE_PATH), AD_UNSUBSCRIBE_PATH, "알림 주소 거르기에서 수신거부 길이 바뀌어요");
    assert.match(AD_UNSUBSCRIBE_LINE, /내 계정 › 동의/);
    // 2026-12-06 내 계정이 참고 앱 내 계정 틀(MeGroup 묶음 + 흰 카드)로 옮겨 묶음 부품 이름만 바뀌었다 — 자리(id me-consents)와 이름은 그대로
    assert.match(read("app/plan/me/page.tsx"), /<MeGroup id="me-consents" title="동의">/);
    // ?to=consents 로 들어오면 표가 그 칸으로 내려 준다
    assert.match(read("components/account-consents/AccountConsents.tsx"), /new URLSearchParams\(window\.location\.search\)\.get\("to"\) === "consents"\) document\.getElementById\("me-consents"\)\?\.scrollIntoView\(/, "수신거부 길로 들어와도 동의 칸으로 내려가지 않아요");
  });

  await rule("9) 바꾸는 길 — 같은 사이트 · 횟수 제한 · 로그인 · 광고 수신만 받는다(필수 · 다른 종류는 그 길로)", () => {
    const route = read("app/api/account/consents/route.ts");
    assert.match(route, /crossSiteBlocked\(request\)/);
    assert.match(route, /enforceRateLimit\("account-consents"/);
    assert.match(route, /z\.object\(\{ kind: z\.literal\("marketing"\), agreed: z\.boolean\(\) \}\)\.strict\(\)/);
    assert.match(route, /setMarketingConsent\(marketingConsentStore\(\), user\.id, parsed\.data\.agreed, new Date\(\)\)/);
  });
}

main().then(() => console.log("account-consents: all rules passed")).catch((error) => { console.error(error); process.exit(1); });
