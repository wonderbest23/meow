import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentAction, Brain, RunState } from "../lib/agent/run/types";
import { FakeWeb } from "./agent-general-fake";

/*
 * 로그인은 대화 안 카드가 먼저 — 2026-12-08 사장님: 예전에는 로그인이 필요하면 대화 안에 아이디 · 비밀번호 카드(금고 카드)나 간편인증 고르기가 떴는데,
 * 지금은 전부 브라우저를 띄워 손님이 하나하나 하게 바뀌었다. 까닭: '어디서 돌릴지' 표(lib/agent/where.ts)가 앱 안의 지금 하는 일을 모두 휴대폰 안으로 보냈고(phone-first),
 * 휴대폰 안 일은 금고를 붙이지 않아(scripts/agent-runner/remote/core.ts) 로그인 화면이 늘 브라우저 넘겨받기가 됐다. 실제 AI · 실제 사이트 · 작업 서버 0.
 *   1) 표       앱 안 + 문 열림 + 지금 하는 일의 기본은 서버(금고 카드가 뜨는 곳). 휴대폰 안은 서버 브라우저를 막은 사이트만. 서버로 가는 지금 하는 일은 모두
 *               휴대폰이 이어받을 수 있다(phoneCanTakeOver — 카드로 안 되는 QR · 앱 넘김 로그인을 만나면 휴대폰 안으로)
 *   2) 대화     열린 사이트 · 목표만인 일은 서버로 시작하고 phoneNext 를 싣는다. 서버를 막는 표의 사이트는 휴대폰 안
 *   3) 엔진     서버 일이 아이디 · 비밀번호 로그인 화면을 만나면 브라우저 넘겨받기가 아니라 금고 카드(대화 안 카드 · screen:false).
 *               QR 찍기 로그인(카드로 안 됨)은 phoneNext 로 휴대폰 안으로 넘긴다(브라우저는 카드로 안 될 때만)
 *   4) 작업 서버 금고 카드(vaultLogin)는 서버 일에 붙는다 — 기기 일에만 빠진다(기기 화면 스크립트는 비밀 칸에 넣지 않는다)
 * 참고 앱 실측과 같은 순서: 로그인 카드(대화 안) 먼저, QR 로그인은 브라우저 카드 → [브라우저 열기].
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");

const SHOP = "https://shop.example/";
const LOGIN = "https://accounts.example/login";
const ID_PAGE = { text: "로그인 아이디 비밀번호", elements: [{ label: "아이디", kind: "input" as const, inputType: "text" }, { label: "비밀번호", kind: "input" as const, inputType: "password" }, { label: "로그인", kind: "button" as const }] };
const QR_PAGE = { text: "QR코드 로그인 휴대폰 카메라로 QR코드를 스캔하면 로그인돼요. 남은 시간 4:59", elements: [{ label: "아이디로 로그인", kind: "link" as const }] };

async function main() {
  const { whereToRun, allWhereInputs, phoneCanTakeOver } = await import("../lib/agent/where");

  await rule("1) 표 — 지금 하는 일의 기본은 서버(금고 카드), 휴대폰 안은 서버를 막은 사이트만 · 서버로 가는 지금 하는 일은 모두 휴대폰이 이어받을 수 있다", async () => {
    let open = 0;
    for (const input of allWhereInputs()) {
      if (!(input.inApp && input.door && input.job === "now" && input.siteDevice)) continue;
      open++;
      const { where, row } = whereToRun(input);
      const label = `${JSON.stringify(input)} → ${where}(${row})`;
      if (input.serverBlocked || input.phoneOnly) assert.equal(where, "device", `서버를 막은 사이트 · 휴대폰 기능이 꼭 필요한 일은 휴대폰 안(이름 붙은 목록 — scripts/server-first-device-life.test.ts): ${label}`);
      else {
        assert.equal(where, "server", `로그인이 필요하면 대화 안 카드가 먼저 — 서버에서 시작: ${label}`);
        assert.ok(phoneCanTakeOver(input), `카드로 안 되는 로그인(QR)은 휴대폰이 이어받는다: ${label}`);
      }
    }
    assert.ok(open > 0, "열린 칸을 돌았다");
  });

  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
  const talk = async (input: Record<string, unknown>) => {
    const started: Array<Record<string, unknown>> = [];
    const ctx = {
      ownerHash: "o", planId: null, said: [String(input.goal)], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } }, remoteAvailable: true, now: () => new Date("2026-12-08T03:00:00Z"), emit: () => {},
      turn: { say: [] as string[], question: "", cards: 0 }, deviceBrowser: true, connections: async () => [],
      identitySaved: async () => false, identityAvailable: async () => false,
      work: { start: async (spec: Record<string, unknown>) => { started.push(spec); return { ok: true as const, runId: `run-${started.length}` }; }, pending: async () => null, answer: async () => false },
    };
    const result = await tool.run!(ctx as never, input, "call-1") as Record<string, unknown>;
    return { result, started };
  };

  await rule("2) 대화 — 앱 손님의 열린 사이트 · 목표만인 일은 서버로 시작하고 phoneNext 를 싣는다, 서버를 막는 표의 사이트는 휴대폰 안", async () => {
    for (const input of [
      { goal: "메일함 확인해 줘", plan: "메일함을 열게요.", title: "메일 확인", start_url: "https://mail.example/" },
      { goal: "주문 내역 확인해 줘", plan: "주문을 볼게요.", title: "주문 확인", start_url: SHOP },
      { goal: "가게 근처 공영 주차장 알아봐 줘", plan: "찾아볼게요.", title: "주차장 찾기" },
    ]) {
      const out = await talk(input);
      assert.equal(out.started.length, 1, input.title);
      assert.equal(out.started[0].where, undefined, `${input.title}: 서버 브라우저(금고 카드가 뜨는 곳)`);
      assert.equal(out.started[0].phoneNext, true, `${input.title}: QR 등 카드로 안 되는 로그인은 휴대폰으로 이어 가게`);
      assert.equal(out.result.where, "server");
    }
    const gov = await talk({ goal: "통신판매업 신고해 줘", plan: "신고 화면을 열게요.", title: "통신판매업 신고", start_url: "https://www.gov.kr/" });
    assert.equal(gov.started[0].where, "device", "서버 브라우저를 막는 사이트는 휴대폰 안");
  });

  const { AgentRun } = await import("../lib/agent/run/runner") as unknown as { AgentRun: new (opts: Record<string, unknown>) => { start(): Promise<RunState>; state: RunState } };
  const brainOf = (actions: AgentAction[]): Brain => { let n = 0; return { wantsScreenshot: false, async next() { const action = actions[Math.min(n, actions.length - 1)]; n++; return action; } }; };
  // 두뇌가 로그인 화면에서 손님을 부른다(로그인) — 엔진이 그 부름을 금고 카드로 낼지 화면 넘겨받기로 낼지 정한다
  const steps: AgentAction[] = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: LOGIN }, { kind: "ask_human", reason: "login", message: "로그인해 주세요" }, { kind: "done", summary: "끝" }];
  const sealed = { list: async () => [], put: async () => ({ ok: true }), open: async () => null, remove: async () => true };
  const runTo = async (page: typeof ID_PAGE | typeof QR_PAGE, extra: Record<string, unknown>) => {
    const web = new FakeWeb({ [SHOP]: { text: "가게 첫 화면", elements: [{ label: "로그인", kind: "link", to: LOGIN }] }, [LOGIN]: page });
    const run = new AgentRun({ id: "run-c", task: { goal: "주문 내역 확인해 줘", start: SHOP }, vault: {}, brain: brainOf(steps), driver: web, allow: ["shop.example", "accounts.example"], stepDelayMs: 0, sleep: async () => {}, ...extra });
    const done = run.start();
    // 손님 차례에서 멈춘다 — 그 순간의 요청을 본다
    for (let i = 0; i < 200 && run.state.status === "running"; i++) await new Promise((resolve) => setTimeout(resolve, 5));
    const state = run.state;
    void done.catch(() => {});
    return state;
  };

  await rule("3) 엔진 — 서버 일의 아이디 · 비밀번호 로그인은 대화 안 금고 카드(screen:false), QR 로그인은 phoneNext 로 휴대폰 안(브라우저는 카드로 안 될 때만)", async () => {
    const card = await runTo(ID_PAGE, { sealed, vaultLogin: true, phoneNext: true });
    assert.equal(card.status, "needs_human", `상태 ${card.status}`);
    assert.equal(card.request?.kind, "login");
    assert.equal(card.request?.vault, "accounts.example", "금고 카드(대화 안 아이디 · 비밀번호 카드)");
    assert.equal(card.request?.screen, false, "브라우저 화면을 넘기지 않는다");
    const qr = await runTo(QR_PAGE, { sealed, vaultLogin: true, phoneNext: true });
    assert.equal(qr.blocked?.kind, "app_login", "카드로 안 되는 QR 로그인은 휴대폰 안으로 이어 간다");
  });

  await rule("4) 작업 서버 — 금고 카드(vaultLogin)는 서버 일에 붙고 기기 일에만 빠진다", async () => {
    const core = code("scripts/agent-runner/remote/core.ts");
    // 2026-12-08 연결하기도 금고 카드(scripts/login-card-in-chat.test.ts) — 빠지는 것은 기기 일 · 저장 금지 실행뿐
    assert.match(core, /const vaultLogin = Boolean\(this\.deps\.saveVaultItem && !device && !saveOff\);/);
    assert.match(core, /\.\.\.\(vaultLogin \? \{ vaultLogin: true \} : \{\}\)/);
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
