import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLegalDocument, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";
import { CONNECTION_KEEP_DAYS } from "../lib/agent/connections";
import { SITE_POLICIES } from "../lib/agent/run/site-policy";
import { VOICE_VENDOR_LIST } from "../lib/voice/providers";

/*
 * 대행(서버 브라우저) 약관·처리방침 조항이 코드와 같은 말을 하는가 — 규칙 시험.
 * 공개 문서는 '코드로 확인한 것만' 적는다. 코드가 바뀌어 아래 근거가 사라지면 이 시험이 떨어지고, 그때 문서도 고친다.
 */
const terms = JSON.stringify(createLegalDocument("terms", defaultPlatformLegalSettings));
const privacy = JSON.stringify(createLegalDocument("privacy", defaultPlatformLegalSettings));
const ai = JSON.stringify(createLegalDocument("ai", defaultPlatformLegalSettings));
const read = (path: string) => readFileSync(path, "utf8");

// 1) 검토 표시는 주석에만 — 공개 문서에 새면 안 된다
for (const [name, text] of [["terms", terms], ["privacy", privacy], ["ai", ai]] as const) {
  assert.ok(!text.includes("검토 필요"), `${name}: [검토 필요] 표시가 공개 문서에 나왔다`);
}

// 2) 로그인 상태를 맡지 않는 사이트 — 표(site-policy.ts)에 있는 것은 모두 약관 · 처리방침에 이름이 있다
const noSave = SITE_POLICIES.filter((item) => !item.policy.saveLogin);
assert.ok(noSave.length > 0);
for (const item of noSave) {
  assert.ok(terms.includes(item.suffix), `terms: ${item.suffix} 가 빠졌다`);
  assert.ok(privacy.includes(item.suffix), `privacy: ${item.suffix} 가 빠졌다`);
}
assert.match(read("lib/agent/vault-api.ts"), /"site_not_saved"/, "금고 API 가 정부 사이트 줄을 거절한다");

// 3) 보관 기간 — 금고가 실제로 지우는 날 수와 문서의 날 수가 같다
assert.ok(terms.includes(`${CONNECTION_KEEP_DAYS}일 동안 쓰지 않으면`), "terms: 보관 일수");
assert.ok(privacy.includes(`${CONNECTION_KEEP_DAYS}일이 지나면 지웁니다`), "privacy: 보관 일수");
assert.match(read("lib/agent/vault-api.ts"), /export function vaultRowExpired/);
assert.match(read("lib/account-delete.ts"), /removeAgentVaultFor\(/, "탈퇴 때 금고를 지운다");
assert.match(read("lib/talk/tools.ts"), /name: "forget_identity"/, "대화로 본인 정보를 지운다");

// 4) 비밀번호는 받지 않는다 · 암호화 방식
assert.match(read("lib/agent/vault-api.ts"), /아이디 · 비밀번호\(login\)는 받지 않는다/);
assert.ok(privacy.includes("비밀번호는 받지 않습니다"));
assert.match(read("lib/agent/vault-sealed/crypto.ts"), /AES-GCM/);
assert.ok(privacy.includes("AES-256-GCM"));

// 5) 결제 · 송금 · 최종 제출은 손님이 직접 — 안전 규칙에 그 표가 있다
assert.match(read("lib/agent/run/guard.ts"), /export function pressTier/);
assert.match(read("lib/agent/run/guard.ts"), /PAYMENT_BUTTON\.test\(el\.label\) \|\| FINAL_BUTTON\.test\(el\.label\)/);
assert.ok(terms.includes("결제, 송금, 최종 제출은 이용자가 승인하더라도 오늘창업이 누르지 않으며"));

// 6) 음성 — 업체가 하나라도 연결되면(wired) '아직 제공하지 않습니다'를 고쳐야 한다
const wired = VOICE_VENDOR_LIST.filter((vendor) => vendor.wired).map((vendor) => vendor.label);
assert.deepEqual(wired, [], `음성 업체가 연결됐다(${wired.join(", ")}) — 약관 18조 · 처리방침 8절 · 위탁 목록을 '도입'으로 고친 뒤 이 줄을 바꾼다`);
assert.ok(terms.includes("음성 대화 기능은 아직 제공하지 않습니다"));
assert.ok(privacy.includes("음성 대화는 아직 제공하지 않으며"));
for (const vendor of VOICE_VENDOR_LIST) assert.ok(privacy.includes(vendor.label), `privacy: 검토 중인 음성 업체 ${vendor.label}`);

// 7) 대화 기록은 기기에 — 서버 저장이 생기면 처리방침도 바꾼다
assert.match(read("lib/talk/storage.ts"), /window\.localStorage\.setItem\(talkKey\(planId\)/);
assert.ok(privacy.includes("대화 기록은 서버에 저장하지 않고"));

// 8) 본인확인 정보는 AI 에 가지 않는다 · 캡차를 풀지 않는다
assert.match(read("lib/agent/identity.ts"), /두뇌는 그 화면의 그림 · 값을 받지 않는다/);
assert.match(read("lib/agent/run/guard.ts"), /캡차 풀이 · 자동화 숨기기 · 사용자 에이전트 위장은 없다/);
assert.ok(ai.includes("본인확인 정보와 로그인 상태는 보내지 않습니다"));
assert.ok(terms.includes("보안문자를 대신 풀거나"));

// 9) 조항 번호가 겹치거나 빠지지 않는다
for (const [name, type] of [["terms", "terms"], ["privacy", "privacy"], ["ai", "ai"]] as const) {
  const numbers = createLegalDocument(type, defaultPlatformLegalSettings).sections.map((section) => Number(section.title.split(".")[0]));
  assert.deepEqual(numbers, numbers.map((_, index) => index + 1), `${name}: 조항 번호가 1부터 차례대로가 아니다 (${numbers.join(",")})`);
}

console.log(JSON.stringify({ legalAgentFacts: "ok", noSaveSites: noSave.map((item) => item.suffix), keepDays: CONNECTION_KEEP_DAYS, voiceWired: wired.length }));
