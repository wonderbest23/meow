/*
 * 규칙 시험 — 한 번도 AI 글이 채워지지 않은 계획서 홈페이지는, 언제 다시 열어도 채울 길이 있고 까닭을 그대로 말한다.
 * (2026-12-24 운영 앱: 예시 사업 홈페이지가 하루 한도에 걸린 뒤 — 다시 열면 실패 줄도 [다시 채우기]도 없이 기본 글만 남았고,
 *  시안 고르기 화면은 '글을 채우지 못해'라고만 해서 한도 때문인지 알 수 없었다. 실패가 화면 상태에만 있었기 때문이다.)
 *  1) 판정은 초안의 채우기 기록으로(neverAiFilled) — 채운 적 없으면 참, 채웠으면 거짓, 옛 블록형(브레인웨이브 아님)은 거짓
 *  2) 시안을 고르기 전이면 '만든 직후' 신호가 지나도 저절로 다시 채운다(retriesAutoAiFill) · 고른 뒤에는 저절로 돌리지 않는다 · 채운 적 있으면 돌리지 않는다
 *  3) 화면: 여는 길이 그 한 곳 판정을 쓰고, [다시 채우기] 줄은 화면 상태만이 아니라 채우기 기록으로도 보인다
 *  4) 까닭: 서버의 하루 한도 거절(AI_FILL_LIMIT)은 한도라고 말한다 — 시안 고르기 화면 · 편집 화면 둘 다 · 다섯 말 모두에 문구가 있다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_FILL_LIMIT_CODE, aiFillLimited, needsAutoAiFill, neverAiFilled, REFILL_NOTICE_TEXT, refillNotice, retriesAutoAiFill } from "../lib/landing/ai-fill-auto";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const at = "2026-12-24T01:00:00.000Z";
const later = "2026-12-24T01:05:00.000Z";
const site = (pageData: Record<string, unknown> | null, updatedAt = at, versions: unknown[] = []) => ({ createdAt: at, updatedAt, versions, draft: { pageData } });
const fresh = { brainwave: { page: "0-290" } };
const filled = { brainwave: { page: "0-290" }, aiFill: { at } };

// 1) 판정은 채우기 기록으로
assert.equal(neverAiFilled(site(fresh)), true, "채운 적 없는 홈페이지");
assert.equal(neverAiFilled(site(fresh, later)), true, "저장한 뒤에도(시안 그리기 · 시안 고르기) 채운 적 없으면 그대로 참");
assert.equal(neverAiFilled(site(fresh, later, [{}])), true, "공개한 뒤에도 채운 적 없으면 참");
assert.equal(neverAiFilled(site(filled)), false, "채운 적 있으면 거짓");
assert.equal(neverAiFilled(site({ blocks: [] })), false, "옛 블록형 홈페이지는 채우기 대상이 아니다");
for (const none of [null, undefined, site(null)]) assert.equal(neverAiFilled(none), false, "초안 자료가 없으면 거짓");

// 2) 열 때 저절로 채울지
assert.equal(needsAutoAiFill(site(fresh, later)), false, "(앞선 규칙) 만든 직후 신호는 저장 한 번에 사라진다");
assert.equal(retriesAutoAiFill(site(fresh, later), true), true, "시안 고르기 전이면 신호가 사라져도 다시 채운다");
assert.equal(retriesAutoAiFill(site(fresh, later), false), false, "시안을 고른 뒤에는 저절로 돌리지 않는다(단추로)");
assert.equal(retriesAutoAiFill(site(filled, later), true), false, "채운 적 있으면 고르기 전이어도 돌리지 않는다");
assert.equal(retriesAutoAiFill(site(fresh), false), true, "막 만든 홈페이지는 예전대로 채운다");

// 3) 화면이 한 곳 판정을 쓴다
const screen = read("app/plan/homepage/HomepageScreen.tsx");
assert.ok(screen.includes("retriesAutoAiFill(data.site, pick)"), "여는 길: 저절로 채울지는 한 곳 판정으로");
assert.ok(!/[^a-zA-Z]needsAutoAiFill\(data\.site\)/.test(screen), "여는 길이 '만든 직후' 신호만 보지 않는다");
assert.ok(screen.includes("refillNotice({ failedNow: aiFillFailed, limited: aiFillLimit, never: Boolean(screenPlanId) && neverAiFilled(site), dismissed: refillDismissed })"), "[다시 채우기] 줄은 한 곳 판정으로 — 화면 상태(이번 실패) · 채우기 기록(전에 실패) · 계획서 홈페이지일 때");
assert.ok(screen.includes("REFILL_NOTICE_TEXT[notice]") && screen.includes("runAiFill(projectId, site.updatedAt, false)"), "줄의 말은 표에서 · 단추는 손으로 누르는 채우기");

// 3-1) 줄의 말은 언제나 참(독립 대조 2026-12-24)
const N = (failedNow: boolean, limited: boolean, never: boolean, dismissed = false) => refillNotice({ failedNow, limited, never, dismissed });
assert.equal(N(false, false, false), null, "채운 홈페이지에는 줄이 없다");
assert.equal(N(true, false, true), "failed", "이번에 저절로 채우기가 실패");
assert.equal(N(true, true, true), "limit", "이번에 저절로 채우다 한도");
assert.equal(N(false, true, true), "limit", "손으로 눌러 한도에 걸려도 한도라고 말한다('AI로 다듬지 못해'로 바뀌지 않는다)");
assert.equal(N(false, false, true), "never", "다시 열었을 때 — 기록으로만 안다");
assert.equal(N(false, false, true, true), null, "기록으로만 아는 줄은 닫을 수 있다");
assert.equal(N(true, false, true, true), "failed", "이번 실패 줄은 닫기와 상관없이 보인다");
assert.equal(N(false, true, false), null, "채워졌으면 한도 상태가 남아 있어도 줄이 없다");
assert.ok(!/못해|못했/.test(REFILL_NOTICE_TEXT.never), "기록으로만 아는 줄은 '실패했다'고 말하지 않는다 — AI 를 돌린 적 없는 홈페이지에도 참인 말");
assert.ok(/한도|횟수/.test(REFILL_NOTICE_TEXT.limit) && REFILL_NOTICE_TEXT.limit.includes("내일"), "한도 줄은 까닭과 언제 되는지");
for (const text of Object.values(REFILL_NOTICE_TEXT)) assert.ok(text.includes("[다시 채우기]"), "줄마다 단추 이름");
assert.match(screen, /else if \(aiFillLimited\(data\)\) \{ setAiFillLimit\(true\);/, "한도 거절은 저절로든 손으로든 한도 상태로 적는다(auto 조건 아래에 두지 않는다)");
assert.ok(!/auto && aiFillLimited\(data\)/.test(screen), "한도 상태를 저절로 채우기에만 묶지 않는다");
assert.ok(screen.includes('notice === "never" && <AppButton variant="text" size="small" type="button" onClick={() => setRefillDismissed(true)}>닫기</AppButton>'), "기록으로만 아는 줄에는 닫기");

// 4) 까닭을 그대로
assert.equal(aiFillLimited({ error: { code: AI_FILL_LIMIT_CODE } }), true);
for (const other of [null, undefined, {}, { error: null }, { error: { code: "AI_FAILED" } }, { error: {} }]) assert.equal(aiFillLimited(other), false, "한도가 아닌 실패는 한도라고 하지 않는다");
const route = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
assert.ok(route.includes(`code: "${AI_FILL_LIMIT_CODE}"`), "서버의 한도 거절 코드와 같은 값");
assert.ok(screen.includes("aiFillLimited(data)") && screen.includes("fillLimited={aiFillLimit}"), "화면이 한도 거절을 읽어 시안 고르기 화면에 넘긴다");
const picker = read("app/plan/homepage/HomepagePickThree.tsx");
assert.ok(picker.includes('fillLimited ? tr("homepage.pick.fillLimit") : tr("homepage.pick.fillFailed")'), "시안 고르기 화면: 한도면 한도 줄");
for (const lang of ["ko", "en", "ja", "vi", "zh"]) assert.match(read(`lib/i18n/messages/${lang}.ts`), /"homepage\.pick\.fillLimit": ".+",/, `${lang}: 한도 줄 문구`);
assert.match(read("lib/i18n/messages/ko.ts"), /"homepage\.pick\.fillLimit": "[^"]*(횟수|한도)[^"]*내일[^"]*"/, "한국어 줄은 까닭(횟수)과 언제 되는지(내일)를 말한다");
/* 시안 고르기 화면에서 할 일은 고르기다 — 고르면 저절로 채우지 않으니(retriesAutoAiFill picking false) '다시 열면 채워 드려요'는 거짓이 된다. 고른 뒤의 길(단추)을 말한다 */
assert.match(read("lib/i18n/messages/ko.ts"), /"homepage\.pick\.fillLimit": "[^"]*고른 뒤[^"]*\[다시 채우기\][^"]*"/, "한국어 줄은 고른 뒤 누를 단추를 가리킨다");
assert.ok(!/"homepage\.pick\.fillLimit": "[^"]*다시 열면/.test(read("lib/i18n/messages/ko.ts")), "'다시 열면 채워 드려요'라고 약속하지 않는다");

console.log("rule-homepage-refill-offer: 채운 적 없는 홈페이지는 다시 열어도 채울 길이 있다 · 고르기 전엔 저절로 · 고른 뒤엔 단추 · 한도는 한도라고 말한다 — 통과");
