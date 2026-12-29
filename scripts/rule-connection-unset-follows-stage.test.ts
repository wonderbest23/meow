import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkAction, type GuardContext } from "../lib/agent/run/guard";
import { AGENT_CONNECTIONS } from "../lib/agent/connections";
import { CONNECTION_GROUPS, CONNECTION_KINDS, UNSET_LABEL, UNSET_LINE, ALWAYS_ASK_NOTE, savedModeFor } from "../lib/agent/connection-settings";
import { connectionSettingsView } from "../lib/agent/connection-settings-api";
import { AUTONOMY_LEVELS } from "../lib/prefs/autonomy";
import type { AgentAction, Observation } from "../lib/agent/run/types";

/*
 * 손님이 따로 정하지 않은 연결은 '어디까지 알아서 할까요'에서 고른 단계대로 한다 — 2026-12-19 운영 점검:
 * 스마트스토어 가입 화면까지 가는데 걸음마다 "'가입하기'을(를) 눌러 볼까요?" 승인 카드가 떠서 한 걸음에 40초쯤 걸렸다.
 * 까닭은 연결 권한 표의 빈칸을 '먼저 묻기'로 읽은 것 — 손님이 고른 단계(기본: 되돌리기 어려운 것만 묻기)가 연결 사이트에서만 무시됐다.
 * 사장님 결정(2026-12-19): "가입 · 결제 · 제출 직전에만 묻도록".
 *   1) 빈칸 = 표가 없는 것과 같은 판정 — 모든 연결 × 모든 단계 × 걸음 종류(열기 · 링크 누르기 · 칸 채우기 · 보내기 · 제출 · 결제 단추)
 *   2) 기본 단계에서 연결 사이트의 열기 · 링크 누르기 · 칸 채우기는 묻지 않는다 · '다 물어보기'에서는 묻는다
 *   3) 결제 · 최종 제출 · 지우기 단추는 빈칸이어도 어느 단계에서도 묻는다
 *   4) 손님이 정한 칸은 그대로 — 먼저 묻기는 묻고 · 하지 않기는 막고 · 바로 하기는 지난다(단계와 상관없이)
 *   6) 묻는 글에 '을(를)' 같은 기계 글이 없다 — 받침 있는 이름 · 없는 이름 · 영어 · 숫자 모두
 *   5) 화면은 빈칸을 '먼저 묻기'라고 보이지 않는다 — '고른 단계대로'라고 보이고 안내 줄도 같은 말을 한다
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

type El = { label: string; kind: "button" | "link" | "input"; submit?: boolean };
const page = (url: string, elements: El[]): Observation => ({ url, title: "", text: "화면", elements: elements.map((el, index) => ({ ...el, rect: { x: 0, y: index * 50, w: 100, h: 40 } })), focused: null }) as unknown as Observation;
const click = { kind: "click", x: 10, y: 10 } as AgentAction;
const STAGES = AUTONOMY_LEVELS.map((level) => level.id);
const sites = AGENT_CONNECTIONS.map((connection) => ({ connection, url: `https://www.${connection.site}/page` }));
const ctx = (observation: Observation, site: string, extra: Partial<GuardContext>): GuardContext => ({ observation, allow: [site, "start.example.com"], allowedTexts: [], typing: "free", ...extra });

const STEPS: Array<{ name: string; make(url: string): { action: AgentAction; observation: Observation } }> = [
  { name: "열기", make: (url) => ({ action: { kind: "navigate", url } as AgentAction, observation: page("https://start.example.com/", []) }) },
  { name: "링크 누르기", make: (url) => ({ action: click, observation: page(url, [{ label: "가입하기", kind: "link" }]) }) },
  { name: "자세히 보기", make: (url) => ({ action: click, observation: page(url, [{ label: "자세히 보기", kind: "link" }]) }) },
  { name: "칸 채우기", make: (url) => ({ action: { kind: "type", text: "오늘가게" } as AgentAction, observation: { ...page(url, [{ label: "상호", kind: "input" }]), focused: 0 } as Observation }) },
  { name: "보내기 단추", make: (url) => ({ action: click, observation: page(url, [{ label: "보내기", kind: "button", submit: true }]) }) },
  { name: "제출 단추", make: (url) => ({ action: click, observation: page(url, [{ label: "신청서 제출", kind: "button", submit: true }]) }) },
  { name: "결제 단추", make: (url) => ({ action: click, observation: page(url, [{ label: "결제하기", kind: "button", submit: true }]) }) },
  { name: "탈퇴 단추", make: (url) => ({ action: click, observation: page(url, [{ label: "회원 탈퇴", kind: "button", submit: true }]) }) },
];

rule("1) 빈칸은 표가 없는 것과 같은 판정이다 — 모든 연결 × 단계 × 걸음", () => {
  let cells = 0;
  for (const { connection, url } of sites) for (const autonomy of STAGES) for (const step of STEPS) {
    const { action, observation } = step.make(url);
    const empty = checkAction(action, ctx(observation, connection.site, { autonomy, connectionModes: {} }));
    const row = checkAction(action, ctx(observation, connection.site, { autonomy, connectionModes: { [connection.id]: {} } }));
    const none = checkAction(action, ctx(observation, connection.site, { autonomy, connectionModes: null }));
    assert.equal(empty.verdict, none.verdict, `${connection.id} · ${autonomy} · ${step.name} (빈 표)`);
    assert.equal(row.verdict, none.verdict, `${connection.id} · ${autonomy} · ${step.name} (빈 줄)`);
    assert.equal(empty.verdict === "ask" ? empty.ask.message : null, none.verdict === "ask" ? none.ask.message : null, `${connection.id} · ${autonomy} · ${step.name} 묻는 글`);
    cells++;
  }
  assert.equal(cells, sites.length * STAGES.length * STEPS.length);
});

rule("2) 기본 단계에서는 연결 사이트의 열기 · 링크 · 칸 채우기를 묻지 않고, '다 물어보기'에서는 묻는다", () => {
  for (const { connection, url } of sites) for (const step of [STEPS[0], STEPS[2], STEPS[3]]) {
    const { action, observation } = step.make(url);
    for (const autonomy of ["ask_irreversible", "max_auto"]) assert.equal(checkAction(action, ctx(observation, connection.site, { autonomy, connectionModes: {} })).verdict, "allow", `${connection.id} · ${autonomy} · ${step.name}`);
    assert.equal(checkAction(action, ctx(observation, connection.site, { autonomy: "ask_all", connectionModes: {} })).verdict, "ask", `${connection.id} · 다 물어보기 · ${step.name}`);
  }
});

rule("3) 결제 · 최종 제출 · 탈퇴 단추는 빈칸이어도 어느 단계에서도 묻는다", () => {
  for (const { connection, url } of sites) for (const autonomy of STAGES) for (const step of STEPS.slice(5)) {
    const { action, observation } = step.make(url);
    assert.equal(checkAction(action, ctx(observation, connection.site, { autonomy, connectionModes: {} })).verdict, "ask", `${connection.id} · ${autonomy} · ${step.name}`);
  }
});

rule("4) 손님이 정한 칸은 단계와 상관없이 그대로다", () => {
  for (const { connection, url } of sites) for (const autonomy of STAGES) {
    const { action, observation } = STEPS[2].make(url);
    const at = (mode: "auto" | "ask" | "off") => checkAction(action, ctx(observation, connection.site, { autonomy, connectionModes: { [connection.id]: { look: mode } } })).verdict;
    assert.equal(at("ask"), "ask", `${connection.id} · ${autonomy} 먼저 묻기`);
    assert.equal(at("off"), "block", `${connection.id} · ${autonomy} 하지 않기`);
    assert.equal(at("auto"), "allow", `${connection.id} · ${autonomy} 바로 하기`);
  }
  for (const kind of CONNECTION_KINDS) {
    assert.equal(savedModeFor({}, "naver", kind.id), null, `${kind.id} 빈칸`);
    assert.equal(savedModeFor({ naver: { [kind.id]: "off" } }, "naver", kind.id), "off");
  }
  assert.equal(savedModeFor({ naver: { pay: "auto" } as never }, "naver", "pay"), "ask", "고를 수 없는 '바로 하기'는 닫힌 쪽");
});

rule("5) 화면은 빈칸을 '항상 확인'이라고 보이지 않는다", () => {
  for (const connection of AGENT_CONNECTIONS) {
    const view = connectionSettingsView(connection.id, { groups: {}, legacy: {} }, "none")!;
    for (const item of view.permissions) { assert.equal(item.unset, true, `${connection.id} ${item.kind}`); assert.equal(item.modeLabel, UNSET_LABEL); assert.notEqual(item.modeLabel, "항상 확인"); }
    for (const group of CONNECTION_GROUPS) {
      const saved = connectionSettingsView(connection.id, { groups: { [connection.id]: { [group.id]: "ask" } }, legacy: {} }, "none")!.permissions.find((item) => item.kind === group.id)!;
      assert.equal(saved.unset, false); assert.equal(saved.modeLabel, "항상 확인");
    }
  }
  // 빈칸이 무엇을 따르는지는 그 줄을 눌렀을 때 고르는 시트에서 말한다(화면 아래 안내는 '누가 누르나' 한 줄뿐)
  assert.match(UNSET_LINE, /^정하지 않으면 '자동 처리 범위'를 따라요\.$/);
  assert.match(readFileSync(new URL("../app/plan/my/ConnectionSettingsDetail.tsx", import.meta.url), "utf8"), /<ChoiceSheet title=\{row\.label\} line=\{row\.unset \? UNSET_LINE : /);
  for (const line of [ALWAYS_ASK_NOTE, UNSET_LINE]) assert.doesNotMatch(line, /정하지 않(?:은 일은|으면) (?:하기 전에 )?먼저 물어요/);
});

rule("6) 묻는 글에 '을(를)' 같은 기계 글이 없다", () => {
  const url = "https://example.com/page";
  for (const label of ["가입하기", "다음", "자세히 보기", "Sign up", "Next", "2단계", "판매자 가입 신청하러 가는 아주 긴 이름의 링크", "상품 등록"]) for (const kind of ["link", "button"] as const) {
    const verdict = checkAction(click, ctx(page(url, [{ label, kind }]), "example.com", { autonomy: "ask_all", connectionModes: null }));
    assert.equal(verdict.verdict, "ask", label);
    if (verdict.verdict === "ask") { assert.doesNotMatch(verdict.ask.message, /\([가-힣]\)|[가-힣]\([가-힣]\)/, verdict.ask.message); assert.match(verdict.ask.message, /버튼을 눌러 볼까요\?$/, verdict.ask.message); }
  }
});

if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
console.log("\nrule-connection-unset-follows-stage ok");
