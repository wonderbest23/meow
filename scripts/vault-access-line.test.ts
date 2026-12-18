import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accessView, type AccessRow } from "../lib/agent/vault-access";
import { ACCESS_TEXT, accessLine, readAccessStatus } from "../lib/agent/vault-access-text";

/*
 * 서버 금고 접근 상태 화면(작업표 03-L159, 참고 앱 코드 SP:1303-1319 active · partial · none · off + 가장 이른 만료) — 규칙:
 *   (a) 상태 넷이 모두 다른 글 · 켜짐/일부는 가장 이른 만료 날짜를 붙인다 · 만료 · 꺼짐은 날짜 없음
 *   (b) 서버 몸통(accessView)을 그대로 읽는다 — 끄기 · 만료 · 켜짐 줄이 화면 글과 맞물린다. 모양이 틀리면 줄 없음
 *   (c) 화면: 연결 화면 맨 위(휴대폰 금고 줄 다음) · 휴대폰 금고 줄 · 시트와 같은 부품(phone-vault.module.css · TalkSheet · AppButton) · 기간 칩 VAULT_DAYS · 끄기는 확인 창
 *   (d) 서버 길이 404(스위치 꺼짐 · 운영자 아님)면 아무것도 그리지 않는다 · 조작은 같은 길 POST {op} 하나
 */
const read = (path: string) => readFileSync(path, "utf8");
const NOW = Date.parse("2026-12-05T03:00:00Z");

// (a)
const lines = (["active", "partial", "none", "off"] as const).map((state) => accessLine({ state, days: 7, notAfter: "2026-12-12T03:00:00Z" }));
assert.equal(new Set(lines).size, 4, "상태마다 다른 글");
assert.match(lines[0], /켜짐 · 12월 12일까지$/);
assert.match(lines[1], /일부만 켜짐 · 12월 12일까지$/);
assert.ok(!/까지/.test(lines[2]) && !/까지/.test(lines[3]), "만료 · 꺼짐은 날짜 없음");

// (b)
const row = (patch: Partial<AccessRow>): AccessRow => ({ days: 7, offAt: null, resumedAt: null, serverRenewedAt: "2026-12-05T00:00:00Z", serverNotAfter: "2026-12-12T00:00:00Z", ...patch });
assert.equal(accessLine(readAccessStatus(accessView(row({}), NOW))!), "서버 금고 접근 켜짐 · 12월 12일까지");
assert.equal(accessLine(readAccessStatus(accessView(row({ offAt: "2026-12-05T01:00:00Z" }), NOW))!), "서버 금고 접근 꺼짐");
assert.equal(accessLine(readAccessStatus(accessView(row({ serverNotAfter: "2026-12-04T00:00:00Z" }), NOW))!), "서버 금고 접근 만료");
assert.equal(readAccessStatus({ state: "weird" }), null);
assert.equal(readAccessStatus(null), null);

// (c)
const line = read("components/vault-access-line.tsx");
assert.match(line, /from "\.\/phone-vault\.module\.css"/, "휴대폰 금고 줄과 같은 CSS");
assert.match(line, /<TalkSheet name="vault-access"/);
assert.match(line, /VAULT_DAYS\.map/, "기간 칩 = 휴대폰 금고 시트와 같은 값");
assert.match(line, /askConfirm\(\{[\s\S]*ACCESS_TEXT\.offConfirm/, "끄기는 확인 창");
assert.match(line, /data-vault-access-line=\{status\.state\}/);
const screen = read("app/plan/my/apps/AppsScreen.tsx");
assert.ok(screen.indexOf("<PhoneVaultLine") >= 0 && screen.indexOf("<VaultAccessLine") > screen.indexOf("<PhoneVaultLine"), "연결 화면(나 탭 › 앱 · 서비스 연결) 보관 상자 아래, 휴대폰 금고 줄 다음");
assert.ok(screen.indexOf("data-apps-secure") < screen.indexOf("<PhoneVaultLine") && screen.indexOf("<VaultAccessLine") < screen.indexOf("data-apps-pills"), "보관 상자와 분류 알약 사이");

// (d)
assert.match(line, /fetch\(API, \{ cache: "no-store" \}\)/);
assert.match(line, /if \(!res\?\.ok\) return null/, "404 면 줄 없음");
assert.equal((line.match(/method: "POST"/g) ?? []).length, 1, "조작은 POST 한 길");
assert.ok(ACCESS_TEXT.keepNote.includes("오늘창업"), "참고 앱 이름 없음");

console.log("vault-access-line: 상태 넷(active · partial · none · off) · 가장 이른 만료 · 같은 부품 — 통과");
