import type { RequestAnswer } from "../run/requests";
import type { RunState } from "../run/types";

/*
 * 작업 카드 ↔ 작업 서버의 실시간 연결(손님 기기에서 돈다). 카드는 이 모양만 알고, 어디에 어떻게 붙는지는 여기서 갈아 끼운다.
 *   remoteLive  운영 — 오늘창업 서버에서 5분 입장권을 받아 wss://작업서버/runs/:id/live?token= 에 직접 붙는다.
 *               끊기거나 만료되면 /api/agent/runs/:id/token 으로 새 입장권을 받아 다시 붙는다. 손님 기기는 열쇠를 받지 않는다.
 *   devSseLive  개발용 작업 서버(scripts/agent-runner/server.ts · 127.0.0.1) — 잠금 없는 SSE + POST. 운영 화면은 쓰지 않는다.
 * 오가는 말(웹소켓, JSON 한 줄씩) — 개발용 서버의 SSE 이벤트 · POST 본문과 같은 모양:
 *   작업 서버 → 손님   { event: "state", data: RunState } · { event: "frame", data: { data(base64 jpeg), width, height } } · { event: "fields", data: [{ x, y, w, h, secret }] }
 *   손님 → 작업 서버   { type: "input", input: { type: "tap" | "text" | "key" | "scroll", … } } · { type: "resume", saveLogin }(요청 장부를 모르는 예전 작업 서버)   (좌표는 0~1 비율)
 *   승인 요청 카드의 답은 웹소켓이 아니라 오늘창업 서버를 거친다 — POST /api/agent/runs/:id/answer { requestId, answer: { action, optionId? }, saveLogin }. 먹었는지가 돌아와야 화면이 '답함'을 확정한다
 * 멈추기는 오늘창업 서버를 거친다(/api/agent/runs/:id/stop). 손님이 누르고 입력한 것은 이 파일 어디에도(변수 · 저장소 · 기록) 남기지 않는다.
 */
export type LiveFrame = { data: string; width: number; height: number };
export type LiveField = { x: number; y: number; w: number; h: number; secret: boolean };
export type LiveTicket = { url: string; token: string };
/** lost: 연결이 끊겨 다시 붙는 중 · gone: 작업을 찾지 못함(없음 · 남의 것 · 기능 꺼짐) */
export type LiveHandlers = { onState(state: RunState): void; onFrame(frame: LiveFrame): void; onFields(fields: LiveField[]): void; onLost(): void; onGone(): void };
/** answer: 승인 요청 카드의 답 — 한 길(/api/agent/runs/:id/answer)로 가고, 먹었는지(ok) · 아니면 까닭 한 줄(why)이 돌아온다 */
export type LiveAnswer = { ok: true } | { ok: false; why: string };
export type LiveLink = { input(input: unknown): void; resume(saveLogin: boolean): void; answer(requestId: string, answer: RequestAnswer, saveLogin?: boolean): Promise<LiveAnswer>; stop(): void; close(): void };
const ANSWER_FAILED = "지금은 답을 전하지 못했어요. 다시 눌러 주세요.";
async function sendAnswer(url: string, requestId: string, answer: RequestAnswer, saveLogin: boolean): Promise<LiveAnswer> {
  try {
    const res = await post(url, { requestId, answer, saveLogin });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => null) as { error?: { message?: string } } | null;
    return { ok: false, why: body?.error?.message || ANSWER_FAILED };
  } catch { return { ok: false, why: ANSWER_FAILED }; }
}
export type LiveConnect = (handlers: LiveHandlers) => LiveLink;

const ENDED = new Set(["done", "failed", "stopped"]);
const post = (url: string, body: unknown = {}) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function remoteLive(runId: string, first?: LiveTicket | null): LiveConnect {
  const api = `/api/agent/runs/${encodeURIComponent(runId)}`;
  return (handlers) => {
    let ticket = first ?? null, socket: WebSocket | null = null, closed = false, ended = false, tries = 0, timer: number | null = null, connecting = false;
    const retry = () => {
      if (closed || ended || timer !== null) return;
      handlers.onLost();
      timer = window.setTimeout(() => { timer = null; void connect(); }, Math.min(1000 * 2 ** tries++, 15_000));
    };
    async function connect() {
      if (closed || ended || connecting || socket) return;
      connecting = true;
      try {
        if (!ticket) {
          const res = await post(`${api}/token`);
          if (closed) return;
          // 없는 작업 · 남의 작업 · 로그아웃 · 기능 꺼짐 — 다시 붙지 않는다. 그 밖(작업 서버가 잠깐 안 됨 · 너무 잦음)은 조금 뒤 다시
          if ([401, 403, 404, 503].includes(res.status)) { ended = true; handlers.onGone(); return; }
          const body = res.ok ? await res.json() as { live?: LiveTicket } : null;
          if (!body?.live?.url || !body.live.token) { retry(); return; }
          ticket = body.live;
        }
        const used = ticket; ticket = null; // 입장권은 한 번 붙을 때만 쓴다 — 끊기면 새로 받는다
        const ws = new WebSocket(`${used.url}?token=${encodeURIComponent(used.token)}`);
        socket = ws;
        ws.onmessage = (event) => {
          let message: { event?: string; data?: unknown };
          try { message = JSON.parse(String(event.data)) as { event?: string; data?: unknown }; } catch { return; }
          tries = 0;
          if (message.event === "state") { const state = message.data as RunState; if (ENDED.has(state.status)) ended = true; handlers.onState(state); }
          else if (message.event === "frame") handlers.onFrame(message.data as LiveFrame);
          else if (message.event === "fields") handlers.onFields(message.data as LiveField[]);
        };
        ws.onclose = () => { if (socket === ws) socket = null; retry(); };
        ws.onerror = () => { try { ws.close(); } catch { /* 이미 닫힘 */ } };
      } catch { retry(); } finally { connecting = false; }
    }
    // 앱으로 돌아오면(화면이 다시 보이면) 기다리지 않고 바로 다시 붙는다
    const wake = () => { if (document.visibilityState === "visible" && !socket && !closed && !ended) { if (timer !== null) { window.clearTimeout(timer); timer = null; } tries = 0; void connect(); } };
    document.addEventListener("visibilitychange", wake);
    void connect();
    const say = (message: unknown) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
    return {
      input: (input) => say({ type: "input", input }),
      resume: (saveLogin) => say({ type: "resume", saveLogin }),
      answer: (requestId, answer, saveLogin) => sendAnswer(`${api}/answer`, requestId, answer, saveLogin === true),
      stop: () => { void post(`${api}/stop`).catch(() => undefined); },
      close: () => { closed = true; document.removeEventListener("visibilitychange", wake); if (timer !== null) window.clearTimeout(timer); const ws = socket; socket = null; if (ws) { ws.onclose = null; ws.close(); } },
    };
  };
}

/** 개발용 작업 서버(잠금 없음 · 내 컴퓨터) — /dev/agent-run 시제품 화면만 쓴다 */
export function devSseLive(server: string, runId: string): LiveConnect {
  const base = `${server}/runs/${encodeURIComponent(runId)}`;
  return (handlers) => {
    const source = new EventSource(`${base}/events`);
    const parse = <T,>(event: Event) => JSON.parse((event as MessageEvent<string>).data) as T;
    source.addEventListener("state", (event) => handlers.onState(parse<RunState>(event)));
    source.addEventListener("frame", (event) => handlers.onFrame(parse<LiveFrame>(event)));
    source.addEventListener("fields", (event) => handlers.onFields(parse<LiveField[]>(event)));
    source.onerror = () => handlers.onLost();
    // 보낸 순서대로 닿게 한 줄로 세운다
    let queue: Promise<unknown> = Promise.resolve();
    const send = (path: string, body: unknown = {}) => { queue = queue.then(() => post(`${base}/${path}`, body).catch(() => undefined)); };
    return { input: (input) => send("input", input), resume: (saveLogin) => send("resume", { saveLogin }), answer: (requestId, answer, saveLogin) => sendAnswer(`${base}/answer`, requestId, answer, saveLogin === true), stop: () => send("stop"), close: () => source.close() };
  };
}
