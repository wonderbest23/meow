import type { RequestAnswer } from "../run/requests";
import type { RunState } from "../run/types";
import { FRAME_WIRE, readFrame } from "./frame-wire";
import { BROWSER_GONE, CLOSE_RUN_ENDED, CLOSE_TOKEN_EXPIRED, realClock, startWatch, type Cancel, type ChannelProbe, type HandoverClock } from "./handover";

/*
 * 작업 카드 ↔ 작업 서버의 실시간 연결(손님 기기에서 돈다). 카드는 이 모양만 알고, 어디에 어떻게 붙는지는 여기서 갈아 끼운다.
 *   remoteLive  운영 — 오늘창업 서버에서 5분 입장권을 받아 wss://작업서버/runs/:id/live?token= 에 직접 붙는다.
 *               끊기거나 만료되면 /api/agent/runs/:id/token 으로 새 입장권을 받아 다시 붙는다. 손님 기기는 열쇠를 받지 않는다.
 *   devSseLive  개발용 작업 서버(scripts/agent-runner/server.ts · 127.0.0.1) — 잠금 없는 SSE + POST. 운영 화면은 쓰지 않는다.
 * 오가는 말(웹소켓, JSON 한 줄씩) — 개발용 서버의 SSE 이벤트 · POST 본문과 같은 모양:
 *   작업 서버 → 손님   { event: "state", data: RunState } · { event: "frame", data: { data(base64 jpeg), width, height } }(예전 작업 서버) · { event: "fields", data: [{ x, y, w, h, secret }] }
 *                      화면 그림은 이진 메시지(lib/agent/remote/frame-wire.ts) — 주소에 frames=bin · view=1|0 을 붙여 알린다. 받은 그림마다 { type: "ack", seq } 를 돌려준다
 *                      화면이 보이는지 바뀌면 { type: "view", on } — 안 보이면 작업 서버가 그림을 0장 보낸다. 그림은 blob 주소로 넘기고 최근 2개만 살려 둔다
 *                      { event: "hello", data: { v, tick, inputs } }(붙자마자 — 예전 작업 서버는 보내지 않는다) · { event: "tick" }(살아 있음 — hello 의 tick 간격마다)
 *   끊김               4410 = 작업이 끝남(까닭 browser_gone 이면 서버 브라우저가 닫힘) — 다시 붙지 않는다 · 4401 = 입장권 만료 — 곧바로 다시 붙는다 · 그 밖 = 1 · 2 · 4 …초 뒤 다시
 *                      (간격은 통로가 10초 넘게 살아 있었을 때만 1초로 돌아간다 — 붙자마자 끊기는 통로를 1초마다 새로 만들지 않는다)
 *   감시 고리          통로가 없으면 5초, 있으면 60초마다 입장권을 새로 받아 두고 · 통로를 검사하고 · 못 보낸 답을 보낸다. 앱으로 돌아오면 1초 뒤 검사(lib/agent/remote/handover.ts)
 *   손님 → 작업 서버   { type: "input", input: { type: "tap" | "text" | "key" | "scroll", … } } · { type: "resume", saveLogin }(요청 장부를 모르는 예전 작업 서버)   (좌표는 0~1 비율)
 *                      { type: "ack", seq }(받은 이진 그림) · { type: "view", on }(화면 그림 칸이 보이는가)
 *   승인 요청 카드의 답은 웹소켓이 아니라 오늘창업 서버를 거친다 — POST /api/agent/runs/:id/answer { requestId, answer: { action, optionId? }, saveLogin }. 먹었는지가 돌아와야 화면이 '답함'을 확정한다
 * 멈추기는 오늘창업 서버를 거친다(/api/agent/runs/:id/stop). 손님이 누르고 입력한 것은 이 파일 어디에도(변수 · 저장소 · 기록) 남기지 않는다.
 */
/** 화면 그림 한 장 — src 는 <img> 에 바로 넣는 주소(이진 그림은 blob: · 예전 작업 서버의 JSON 그림은 data:) */
export type LiveFrame = { src: string; width: number; height: number };
export type LiveField = { x: number; y: number; w: number; h: number; secret: boolean };
export type LiveTicket = { url: string; token: string };
/** 작업 서버가 붙자마자 알리는 것(hello) — 없으면 예전 작업 서버로 본다(tick 없음 · 예전 입력만) */
export type LiveHello = { v?: number; tick?: number; inputs?: string[]; /** 실시간 영상(WebRTC)을 받는다 — 작업 서버가 켜 두었을 때만 */ rtc?: boolean };
/**
 * lost: 연결이 끊겨 다시 붙는 중 · gone: 작업을 찾지 못함(없음 · 남의 것 · 기능 꺼짐) · browserGone: 작업 서버가 서버 브라우저를 잃었다(4410 browser_gone — 다시 붙지 않는다)
 * flush: 감시 고리가 '못 보낸 답이 있으면 지금 보내라'고 알린다(lib/agent/remote/handover.ts)
 */
export type LiveHandlers = { onState(state: RunState): void; onFrame(frame: LiveFrame): void; onFields(fields: LiveField[]): void; onLost(): void; onGone(): void; onBrowserGone?(): void; onHello?(hello: LiveHello): void; onFlush?(): void; /** 실시간 영상 신호(작업 서버 → 기기: offer · closed) — lib/agent/remote/rtc.ts 가 받는다 */ onRtc?(data: unknown): void; /** 기기 안 브라우저 걸음(작업 서버 → 기기) — lib/agent/device/bridge.ts 가 받는다 */ onDevice?(data: unknown): void };
/** answer: 승인 요청 카드의 답 — 한 길(/api/agent/runs/:id/answer)로 가고, 먹었는지(ok) · 아니면 까닭 한 줄(why)이 돌아온다 */
export type LiveAnswer = { ok: true } | { ok: false; why: string; /** 연결 문제로 못 보냈다 — 같은 답을 다시 보내면 된다 */ retry?: boolean };
/** 답 한 번 — 서버 답(상태 번호 · 까닭) 또는 null(통신 실패). 다시 보내기는 부르는 쪽(넘겨받기 상태 기계)이 정한다 */
export type LiveAnswerOnce = { status: number; message?: string } | null;
export type LiveLink = { /** 실시간 영상 신호(기기 → 작업 서버: start · answer · playing · stop) */ rtc?(message: { op: string; sdp?: string }): void; /** 기기 안 브라우저의 답 · 알림(기기 → 작업 서버) */ device?(message: object): void; /** 화면 그림 칸이 지금 손님 눈에 보이는가 — 안 보이면 작업 서버가 그림을 보내지 않는다(바뀔 때만 알린다) */ view?(on: boolean): void; input(input: unknown): void; resume(saveLogin: boolean): void; answer(requestId: string, answer: RequestAnswer, saveLogin?: boolean): Promise<LiveAnswer>; answerOnce?(requestId: string, answer: RequestAnswer, saveLogin?: boolean): Promise<LiveAnswerOnce>; /** 지금 한 번 통로 검사(죽었으면 다시 붙기) */ check?(): void; stop(): void; close(): void };
const ANSWER_FAILED = "연결이 고르지 않아 답을 전하지 못했어요. 다시 보내 주세요.";
/**
 * 답 보내기 — 연결이 끊기거나 서버가 잠깐 못 받으면(던짐 · 5xx) 두 번 더 저절로 다시 보낸다(0.7초 · 2초 뒤). 같은 답이 두 번 실행되지는 않는다:
 * 작업 서버는 대기 중인 그 요청에만 답을 먹이고 나머지는 409 다. 앞 시도가 끊긴 뒤 409 가 오면 앞 시도가 이미 닿은 것으로 본다(카드는 작업 상태로 바뀐다).
 * 끝내 못 보내면 까닭 한 줄과 함께 retry 표시 — 카드의 단추가 [다시 보내기]가 된다. 규칙 시험: scripts/talk-send.test.ts
 * (화면을 직접 만지는 요청의 [다 했어요]는 이 길이 아니라 넘겨받기 상태 기계의 5초 재전송 — lib/agent/remote/handover.ts)
 */
export async function answerWithRetry(send: () => Promise<{ status: number; message?: string }>, wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): Promise<LiveAnswer> {
  const pauses = [700, 2000];
  let cut = false;
  for (let attempt = 0; ; attempt++) {
    const res = await send().catch(() => null);
    if (res && res.status >= 200 && res.status < 300) return { ok: true };
    if (res && res.status === 409 && cut) return { ok: true };
    if (res && res.status < 500) return { ok: false, why: res.message || ANSWER_FAILED };
    cut = true;
    if (attempt >= pauses.length) return { ok: false, why: ANSWER_FAILED, retry: true };
    await wait(pauses[attempt]);
  }
}
async function answerOnce(request: typeof fetch, url: string, requestId: string, answer: RequestAnswer, saveLogin: boolean): Promise<LiveAnswerOnce> {
  try {
    const res = await post(url, { requestId, answer, saveLogin }, request);
    const body = res.ok ? null : await res.json().catch(() => null) as { error?: { message?: string } } | null;
    return { status: res.status, ...(body?.error?.message ? { message: body.error.message } : {}) };
  } catch { return null; }
}
function sendAnswer(url: string, requestId: string, answer: RequestAnswer, saveLogin: boolean, request: typeof fetch = fetch): Promise<LiveAnswer> {
  return answerWithRetry(async () => {
    const res = await answerOnce(request, url, requestId, answer, saveLogin);
    if (!res) throw new Error("offline");
    return res;
  });
}
export type LiveConnect = (handlers: LiveHandlers) => LiveLink;

const ENDED = new Set(["done", "failed", "stopped"]);
const post = (url: string, body: unknown = {}, request: typeof fetch = fetch) => request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** 바깥(브라우저)에 기대는 것 — 시험이 가짜로 갈아 끼운다(scripts/agent-handover.test.ts) */
type SocketLike = { readyState: number; binaryType?: string; onmessage: ((event: { data: unknown }) => void) | null; onclose: ((event: { code: number; reason: string }) => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void };
export type LiveEnv = { /** 이 기기가 기기 안 브라우저를 돌릴 수 있다(앱의 DeviceBrowser 부품) — 붙을 때 device=1. 기기 작업이 아니면 작업 서버가 무시한다 */ device?: boolean; clock: HandoverClock; socket(url: string): SocketLike; fetch: typeof fetch; document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">; /** 그림 → blob 주소 만들기 · 지우기(없으면 브라우저 URL.createObjectURL) */ objectUrl?: { create(jpeg: Uint8Array): string; revoke(url: string): void } };
const blobUrls: NonNullable<LiveEnv["objectUrl"]> = { create: (jpeg) => URL.createObjectURL(new Blob([jpeg.slice()], { type: "image/jpeg" })), revoke: (url) => URL.revokeObjectURL(url) };
const OPEN = 1;
/**
 * 다시 붙기 간격(1 · 2 · 4 …15초)을 처음으로 돌리는 것은 통로가 이만큼 살아 있었을 때만 — 붙자마자 메시지를 받고 곧 끊기는 통로(답이 통로를 못 지남 · 서버가 곧바로 닫음)를
 * 1초마다 새로 만들지 않는다(2026-12-07 운영: 같은 일 · 같은 화면이 분당 47번 새로 붙었다)
 */
export const LIVE_STABLE_MS = 10_000;

export function remoteLive(runId: string, first?: LiveTicket | null, env: Partial<LiveEnv> = {}): LiveConnect {
  const api = `/api/agent/runs/${encodeURIComponent(runId)}`;
  return (handlers) => {
    const clock = env.clock ?? realClock, doc = env.document ?? document, request = env.fetch ?? ((input, init) => fetch(input, init));
    const open = env.socket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
    const urls = env.objectUrl ?? blobUrls;
    let ticket = first ?? null, socket: SocketLike | null = null, closed = false, ended = false, tries = 0, timer: Cancel | null = null, connecting = false, openedAt = 0;
    /* 화면 그림 — 지금 보이는가(카드가 알린다) · 이 통로에 마지막으로 알린 값 · 살려 둔 blob 주소(최근 2개) */
    let viewing = true, told: boolean | null = null;
    const shown: string[] = [];
    const say = (message: unknown) => { if (socket?.readyState === OPEN) socket.send(JSON.stringify(message)); };
    const showFrame = (src: string, width: number, height: number, blob: boolean) => {
      if (blob) { shown.push(src); while (shown.length > FRAME_WIRE.keepUrls) urls.revoke(shown.shift()!); }
      handlers.onFrame({ src, width, height });
    };
    /* 통로 검사 — 마지막 메시지 시각 · 작업 서버가 tick 을 보낸다고 알렸는가 */
    let lastMessageAt = 0, heartbeat = false, refreshing = false;
    const finish = () => { ended = true; watch.stop(); if (timer) { timer(); timer = null; } };
    const retry = () => {
      if (closed || ended || timer !== null) return;
      handlers.onLost();
      timer = clock.after(() => { timer = null; void connect(); }, Math.min(1000 * 2 ** tries++, 15_000));
    };
    async function connect() {
      if (closed || ended || connecting || socket) return;
      connecting = true;
      try {
        if (!ticket) {
          const res = await post(`${api}/token`, {}, request);
          if (closed) return;
          // 없는 작업 · 남의 작업 · 로그아웃 · 기능 꺼짐 — 다시 붙지 않는다. 그 밖(작업 서버가 잠깐 안 됨 · 너무 잦음)은 조금 뒤 다시
          if ([401, 403, 404, 503].includes(res.status)) { finish(); handlers.onGone(); return; }
          const body = res.ok ? await res.json() as { live?: LiveTicket } : null;
          if (!body?.live?.url || !body.live.token) { retry(); return; }
          ticket = body.live;
        }
        const used = ticket; ticket = null; // 입장권은 한 번 붙을 때만 쓴다 — 끊기면 새로 받는다
        // 입장권은 맨 끝에 — 앞에 이진 그림 · 지금 화면이 보이는지(예전 작업 서버는 모르는 칸이라 무시한다)
        const ws = open(`${used.url}?frames=bin&view=${viewing ? 1 : 0}${env.device ? "&device=1" : ""}&token=${encodeURIComponent(used.token)}`);
        ws.binaryType = "arraybuffer";
        socket = ws; heartbeat = false; lastMessageAt = clock.now(); openedAt = clock.now(); told = viewing;
        ws.onmessage = (event) => {
          lastMessageAt = clock.now();
          if (typeof event.data !== "string") {
            const wire = readFrame(event.data);
            if (!wire) return;
            say({ type: "ack", seq: wire.seq });
            showFrame(urls.create(wire.jpeg), wire.width, wire.height, true);
            return;
          }
          let message: { event?: string; data?: unknown };
          try { message = JSON.parse(String(event.data)) as { event?: string; data?: unknown }; } catch { return; }
          if (message.event === "state") { const state = message.data as RunState; if (ENDED.has(state.status)) finish(); handlers.onState(state); }
          else if (message.event === "frame") { const frame = message.data as { data: string; width: number; height: number }; showFrame(`data:image/jpeg;base64,${frame.data}`, frame.width, frame.height, false); }
          else if (message.event === "fields") handlers.onFields(message.data as LiveField[]);
          else if (message.event === "hello") {
            const hello = (message.data ?? {}) as LiveHello; heartbeat = typeof hello.tick === "number" && hello.tick > 0; handlers.onHello?.(hello);
            // 열리기 전에 보임이 바뀌었으면(주소에 실은 값과 다르면) 지금 알린다
            if (told !== viewing) { told = viewing; say({ type: "view", on: viewing }); }
          }
          else if (message.event === "rtc") handlers.onRtc?.(message.data);
          else if (message.event === "device") handlers.onDevice?.(message.data);
          // tick: 살아 있음 신호 — 위에서 시각만 적는다
        };
        ws.onclose = (event) => {
          if (socket !== ws) return;
          socket = null;
          // 4410: 작업이 끝났거나 서버 브라우저가 닫혔다 — 다시 붙지 않는다
          if (event.code === CLOSE_RUN_ENDED) { finish(); if (event.reason === BROWSER_GONE) handlers.onBrowserGone?.(); return; }
          // 4401: 입장권 만료 — 미리 받아 둔 입장권(또는 새 입장권)으로 곧바로 다시 붙는다
          if (event.code === CLOSE_TOKEN_EXPIRED) { tries = 0; void connect(); return; }
          // 한동안 살아 있던 통로가 끊겼으면 1초부터 — 붙자마자 끊긴 통로는 간격을 늘려 간다(LIVE_STABLE_MS)
          if (clock.now() - openedAt >= LIVE_STABLE_MS) tries = 0;
          retry();
        };
        ws.onerror = () => { try { ws.close(); } catch { /* 이미 닫힘 */ } };
      } catch { retry(); } finally { connecting = false; }
    }
    /* 감시 고리(lib/agent/remote/handover.ts) — 통로가 없으면 5초, 있으면 60초마다 입장권을 새로 받아 두고 · 통로를 검사하고 · 못 보낸 답을 보낸다 */
    const refresh = () => {
      if (closed || ended || refreshing) return;
      refreshing = true;
      void post(`${api}/token`, {}, request).then(async (res) => {
        if (closed || ended) return;
        if ([401, 403, 404, 503].includes(res.status)) { finish(); handlers.onGone(); return; }
        const body = res.ok ? await res.json().catch(() => null) as { live?: LiveTicket } | null : null;
        if (body?.live?.url && body.live.token) ticket = body.live;
      }).catch(() => undefined).finally(() => { refreshing = false; });
    };
    const reconnect = () => {
      if (closed || ended) return;
      const ws = socket;
      if (ws) { socket = null; ws.onclose = null; ws.onmessage = null; try { ws.close(); } catch { /* 이미 닫힘 */ } }
      if (timer) { timer(); timer = null; }
      void connect();
    };
    const probe = (): ChannelProbe => (socket && socket.readyState === OPEN ? { kind: "jpeg", open: true, lastMessageAt, heartbeat } : { kind: "none" });
    const watch = startWatch({ clock, probe, refresh, reconnect, flush: () => handlers.onFlush?.() });
    // 앱으로 돌아오면(화면이 다시 보이면) 1초 뒤 한 번 검사한다 — 죽었으면 다시 붙는다
    const wake = () => { if (doc.visibilityState === "visible" && !closed && !ended) watch.visible(); };
    doc.addEventListener("visibilitychange", wake);
    void connect();
    return {
      view: (on) => { if (on === viewing) return; viewing = on; if (socket?.readyState === OPEN && told !== on) { told = on; say({ type: "view", on }); } },
      rtc: (message) => say({ type: "rtc", ...message }),
      device: (message) => say({ ...message, type: "device" }),
      input: (input) => say({ type: "input", input }),
      resume: (saveLogin) => say({ type: "resume", saveLogin }),
      answer: (requestId, answer, saveLogin) => sendAnswer(`${api}/answer`, requestId, answer, saveLogin === true, request),
      answerOnce: (requestId, answer, saveLogin) => answerOnce(request, `${api}/answer`, requestId, answer, saveLogin === true),
      check: () => watch.check(),
      stop: () => { void post(`${api}/stop`, {}, request).catch(() => undefined); },
      close: () => { closed = true; watch.stop(); doc.removeEventListener("visibilitychange", wake); if (timer) timer(); const ws = socket; socket = null; if (ws) { ws.onclose = null; ws.close(); } for (const url of shown.splice(0)) urls.revoke(url); },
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
    source.addEventListener("frame", (event) => { const frame = parse<{ data: string; width: number; height: number }>(event); handlers.onFrame({ src: `data:image/jpeg;base64,${frame.data}`, width: frame.width, height: frame.height }); });
    source.addEventListener("fields", (event) => handlers.onFields(parse<LiveField[]>(event)));
    source.onerror = () => handlers.onLost();
    // 보낸 순서대로 닿게 한 줄로 세운다
    let queue: Promise<unknown> = Promise.resolve();
    const send = (path: string, body: unknown = {}) => { queue = queue.then(() => post(`${base}/${path}`, body).catch(() => undefined)); };
    return { input: (input) => send("input", input), resume: (saveLogin) => send("resume", { saveLogin }), answer: (requestId, answer, saveLogin) => sendAnswer(`${base}/answer`, requestId, answer, saveLogin === true), answerOnce: (requestId, answer, saveLogin) => answerOnce(fetch, `${base}/answer`, requestId, answer, saveLogin === true), stop: () => send("stop"), close: () => source.close() };
  };
}
