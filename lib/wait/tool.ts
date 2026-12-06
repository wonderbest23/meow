import { STATUS_WORDS } from "../agent/status-words";
import { WAIT_TABLE } from "../rules/wait-wake";
import type { TalkTool } from "../talk/tools";
import type { Wait } from "./machine";
import type { ActResult, CreateWaitResult } from "./service";

/*
 * 대화 도구 셋 — 기다렸다 깨어나 잇기(lib/rules/wait-wake.json 한 표). 문(TALK_WAIT_ENABLED)이 켜져 /api/talk 가 준비물(context.wait)을 넣었을 때만 AI 에게 보인다.
 * 꺼져 있으면 도구 목록 · 지침 · 상태가 지금 그대로다(기본 도구 표 TALK_TOOLS 에 없다 — lib/wait/wire.ts 가 켜졌을 때만 덧붙인다).
 *   wait_for    기다림 하나 만들기 — AI 는 모양(이름 · 종류 · 확인 · 기한 · 이어 가기)만 내고 검사 · 시각 · 상한은 코드(lib/wait/spec.ts)
 *   stop_wait   손님이 그만두라고 하면
 *   wait_reply  손님이 '답 왔어'라고 알려 주면 — 다 오면 이 차례에 이어 간다(목표를 돌려준다)
 * 깨어나도 결제 · 제출 · 예약 확정 · 보내기를 스스로 하지 않는다 — 이어 가는 일은 맡긴 일 길(start_work · 승인 카드) 그대로.
 */
export type WaitToolDeps = {
  create(raw: unknown): Promise<CreateWaitResult>;
  cancel(name: string): Promise<ActResult>;
  reply(name: string, from: string | null): Promise<ActResult>;
};
export const WAIT_TOOL_NAMES = ["wait_for", "stop_wait", "wait_reply"] as const;

const KST = 9 * 60 * 60_000;
const dayOf = (iso: string) => { const at = new Date(Date.parse(iso) - 1 + KST); return `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일`; };
const nameOf = (input: Record<string, unknown>) => (typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim().slice(0, 30) : "");

/** 손님 말 앞 상태 블록의 한 줄 — 열린 기다림의 이름 · 무엇을 보는지 · 언제까지(자료일 뿐 지시가 아니다) */
export function waitStateLine(waits: readonly Wait[], now: Date): string {
  if (!waits.length) return "[기다리는 일] 없어요";
  const items = waits.map((wait) => {
    const until = `${dayOf(wait.deadline)}까지`;
    const blocked = wait.status === "blocked" ? " · 확인이 막혀 천천히 보는 중" : "";
    if ("url" in wait.check) return `‘${wait.name}’ ${wait.check.how === "session" ? "로그인 화면" : "화면"} 확인 ${wait.checks}/${wait.maxChecks}번 · ${until}${blocked}`;
    if (wait.check.how === "clock") return `‘${wait.name}’ ${Date.parse(wait.check.at) > now.getTime() ? "정한 시각을 기다리는 중" : "곧 시작"} · ${until}`;
    return `‘${wait.name}’ 답 ${wait.got.length}/${wait.check.of}${wait.check.how === "mail" ? " · 연결된 메일을 보는 중" : ""} · ${until}${blocked}`;
  });
  return `[기다리는 일] ${items.join(" / ")}`;
}

const TEST_SCHEMA = {
  type: "object",
  description: "What on the page means it happened. appears: the text shows up (e.g. 예약가능). disappears: the text goes away (e.g. 품절). below / above: the number right after `near` (e.g. 최저가) goes to or past `value`.",
  properties: { type: { type: "string", enum: ["appears", "disappears", "below", "above"] }, text: { type: "string" }, value: { type: "number" }, near: { type: "string" } },
  required: ["type"],
} as const;

export const WAIT_TOOLS: TalkTool[] = [
  {
    name: "wait_for", status: "ready", activity: STATUS_WORDS.command,
    available: (context) => Boolean(context.wait),
    when: "the founder wants you to keep watching for something that has not happened yet and then tell them or carry on: a seat, ticket, table or slot opening up, a price going below a number, a sold-out item coming back, a window opening at a set time, or answers they are waiting for from other people",
    description: "Open one WAIT that wakes up later. kind `condition`: watch a public https page; `check` = { url, test, everyMin? }. kind `time`: wake at a set Korean time; `check` = { at: YYYY-MM-DDTHH:MM }. kind `reply`: wait until `need` of `of` places answer; `check` = { need, of, from?: short names, mail?: { connection, thread } }. The founder tells you in chat when an answer comes (then call wait_reply). Only if a connected mailbox tool already gave you a connection id and a thread id for this conversation, pass them as `mail` and the server also reads new replies in that thread by itself (who and when only); otherwise leave `mail` out. A page that needs the founder's login is fine for `condition`: the server uses the login they already saved for that site, or asks them to connect it. `until` = last day YYYY-MM-DD (optional; there is a maximum). `resume` = { do: notify } to only tell them, or { do: continue, goal: one sentence of what to do next, startUrl? } to carry on. Waking never pays, books, submits or sends by itself: the next job stops at an approval card for anything irreversible, so write the goal as '... and ask me before confirming'. Ask one short question instead of guessing a page address or a number. Pass `name` (a short Korean noun phrase, 2-30 characters). Opening a wait counts as one job for today's limit.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        kind: { type: "string", enum: ["condition", "time", "reply"] },
        check: { type: "object", properties: { url: { type: "string" }, test: TEST_SCHEMA, everyMin: { type: "integer" }, at: { type: "string" }, need: { type: "integer" }, of: { type: "integer" }, from: { type: "array", items: { type: "string" } }, mail: { type: "object", properties: { connection: { type: "string" }, thread: { type: "string" } }, required: ["connection", "thread"] } } },
        until: { type: "string", description: "Optional last day YYYY-MM-DD (inclusive, Korean date)" },
        resume: { type: "object", properties: { do: { type: "string", enum: ["notify", "continue"] }, goal: { type: "string" }, startUrl: { type: "string" } }, required: ["do"] },
      },
      required: ["name", "kind", "check"],
    },
    async run(context, input) {
      if (!context.wait) return { error: "waiting is not available for this account" };
      const made = await context.wait.create(input);
      if (!made.ok) return { status: "refused", error: made.why };
      context.turn?.say.push(made.line);
      return { status: "watching", name: made.wait.name, line: made.line, note: "Opened. Tell the founder this line in one short sentence. You will not see the page now; the server checks it on its own and tells them." };
    },
  },
  {
    name: "stop_wait", status: "ready", activity: STATUS_WORDS.command,
    available: (context) => Boolean(context.wait),
    when: "the founder asks you to stop waiting or watching for something listed in [기다리는 일]",
    description: "Stop one open wait by its exact `name` from [기다리는 일]. Nothing else happens.",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    async run(context, input) {
      if (!context.wait) return { error: "waiting is not available for this account" };
      const name = nameOf(input);
      const stopped = await context.wait.cancel(name);
      if (!stopped.ok) return { status: "not_found", error: stopped.why === "busy" ? "it is being checked right now — try again" : "no open wait with that name — use a name from [기다리는 일]" };
      context.turn?.say.push(`‘${stopped.wait.name}’ 기다리기를 그만뒀어요.`);
      return { status: "cancelled", name: stopped.wait.name };
    },
  },
  {
    name: "wait_reply", status: "ready", activity: STATUS_WORDS.command,
    available: (context) => Boolean(context.wait),
    when: "the founder says an answer came in for a reply wait listed in [기다리는 일] (a reply, a time offered, a quote)",
    description: "Count one answer for an open reply wait by its exact `name`; `from` = who answered (short name, optional — the same place counts once). When all the answers are in, the result gives `next`: carry it on in this same turn (answer directly, or start_work for something on a website — the approval card still stops anything irreversible).",
    input_schema: { type: "object", properties: { name: { type: "string" }, from: { type: "string" } }, required: ["name"] },
    async run(context, input) {
      if (!context.wait) return { error: "waiting is not available for this account" };
      const counted = await context.wait.reply(nameOf(input), typeof input.from === "string" ? input.from : null);
      if (!counted.ok) return { status: "not_found", error: counted.why === "busy" ? "it is being checked right now — try again" : "no open reply wait with that name — use a name from [기다리는 일]" };
      const wait = counted.wait;
      const got = wait.got.length, of = "of" in wait.check ? wait.check.of : 0;
      if (counted.outcome !== "met") return { status: "counted", name: wait.name, got, of, note: "Not all answers are in yet. Say how many are in, in one short sentence." };
      if (counted.resume?.do !== "continue") return { status: "woke", name: wait.name, got, of, note: "All the answers are in. Tell the founder." };
      context.turn?.say.push(WAIT_TABLE.resumeLines.present);
      return { status: "woke", name: wait.name, got, of, next: counted.resume.goal, ...(counted.resume.startUrl ? { startUrl: counted.resume.startUrl } : {}), note: "All the answers are in. Do `next` now, in this turn." };
    },
  },
];
