import type { ServerTalk } from "./history-sync";
import type { TalkMessage } from "./protocol";
import type { TalkQueued } from "./work-line-keep";

/*
 * 서버가 끝까지 — 앱 쪽 끊김(강제 종료 · 비행기 모드)은 '중단'이 아니다(명세 10 §12-5 [실측]).
 * 참고 앱은 손님 앱이 끊겨도 서버 일이 계속되고, 다시 열거나 다시 붙으면 그동안 끝난 답이 한꺼번에 들어온다. '이어서' 칩은 뜨지 않는다.
 *   서버(/api/talk)  TALK_FINISH_ON_DISCONNECT=1 이고 서버 기록이 켜져 있으면 손님 연결이 끊겨도 AI 차례를 멈추지 않는다 —
 *                    Workers 가 응답 뒤에도 차례를 이어 가게 ctx.waitUntil 에 맡기고(keepTurnAlive), 머리글 x-talk-finish: 1 로 화면에 알린다
 *   화면(Talk.tsx)   흐름이 도중에 끊기면 실패 문구 · 칩 대신 회색 띠(TALK_FINISH_BAND)를 띄우고, 다시 붙기 간격(1·2·4·8·15·30초, 명세 02 §3-1 `J/ds4.java:12`)으로
 *                    서버 기록(/api/talk/history)을 다시 받아 그 답이 '만드는 중'에서 벗어나면 채운다(recoverTalkAnswer). 연결이 돌아오면 기다리지 않고 바로 묻는다
 *   칩               서버 쪽에서 끊긴 답(AI 실패 · 3분 넘게 멈춘 답)에만 남는다(12-5 결론 — 모양은 [못 봄], 지금 칩 그대로)
 * 규칙 시험: scripts/talk-finish.test.ts
 */
export const TALK_FINISH_ENV = "TALK_FINISH_ON_DISCONNECT";
export const talkFinishOnServerEnabled = (env: Record<string, string | undefined> = process.env) => env[TALK_FINISH_ENV]?.trim() === "1";
/** 서버 → 화면: 이 차례는 손님 연결이 끊겨도 서버가 끝까지 한다 */
export const TALK_FINISH_HEADER = "x-talk-finish";
/** 다시 붙기 간격(명세 02 §3-1 앱 코드 사실) — 마지막 값에서 머문다 */
export const TALK_RECONNECT_STEPS_MS = [1000, 2000, 4000, 8000, 15000, 30000] as const;
/** 흐름이 끊긴 동안 입력창 위 회색 띠(10 §12-5 — 연결 끊김 띠 자리, 우리 말) */
export const TALK_FINISH_BAND = "연결이 끊겼어요. 다시 연결되면 답을 마저 보여 드릴게요.";
/** 이만큼 기다려도 못 받으면 포기 — 서버 기록이 '보내는 중' 답을 끊김으로 보는 때(3분, lib/talk/history.ts staleSendingMs) 뒤 조금 더 */
export const TALK_FINISH_GIVE_UP_MS = 4 * 60_000;

/** 응답 뒤에도 차례를 이어 가게 — Workers 의 ctx.waitUntil. 개발 · 시험(Node)에는 없으니 조용히 넘긴다 */
export async function keepTurnAlive(work: Promise<unknown>) {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { ctx } = await getCloudflareContext({ async: true });
    ctx.waitUntil(work.catch(() => undefined));
  } catch { /* Cloudflare 밖 — 요청이 끝날 때까지 그대로 돈다 */ }
}

export type RecoverInput = {
  answerId: string;
  read: () => Promise<ServerTalk>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  giveUpMs?: number;
};
/**
 * 끊긴 흐름의 답을 서버 기록에서 받는다 — 그 답이 기록에 있고 '만드는 중'이 아니면 돌려준다(끝났거나 서버 쪽에서 끊김).
 * 연결이 안 되거나 아직 없거나 만드는 중이면 다시 붙기 간격으로 다시 묻는다. 포기 시각까지 못 받으면 null.
 */
export async function recoverTalkAnswer(input: RecoverInput): Promise<TalkMessage | null> {
  return (await recoverTalkTurn(input))?.answer ?? null;
}

/**
 * 끊긴 차례를 서버 기록에서 — 답과 함께, 그 차례에서 줄 선 부탁(손님 말 줄의 queued)도 받는다.
 * 끊겨서 화면이 queued 흐름을 못 받았어도 서버가 끝까지 한 차례의 줄이 사라지지 않게(lib/talk/work-line-keep.ts). 서버는 줄을 답을 끝내기 전에 적는다
 */
export async function recoverTalkTurn(input: RecoverInput & { saidId?: string }): Promise<{ answer: TalkMessage; queued: TalkQueued[] } | null> {
  const until = input.now() + (input.giveUpMs ?? TALK_FINISH_GIVE_UP_MS);
  for (let tries = 0; input.now() < until; tries++) {
    await input.sleep(Math.min(TALK_RECONNECT_STEPS_MS[Math.min(tries, TALK_RECONNECT_STEPS_MS.length - 1)], Math.max(0, until - input.now())));
    const got = await input.read().catch((): ServerTalk => ({ enabled: false }));
    if (!got.enabled) continue;
    const answer = got.messages.find((message) => message.id === input.answerId);
    if (answer && !(got.sending ?? []).includes(input.answerId)) return { answer, queued: (input.saidId && got.messages.find((message) => message.id === input.saidId)?.queued) || [] };
  }
  return null;
}

/** 브라우저 — 정한 시간만큼 기다리되 연결이 돌아오거나 화면이 다시 보이면 바로 깬다 */
export function wakeableSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") { setTimeout(resolve, ms); return; }
    const done = () => { window.clearTimeout(timer); window.removeEventListener("online", done); document.removeEventListener("visibilitychange", visible); resolve(); };
    const visible = () => { if (document.visibilityState === "visible") done(); };
    const timer = window.setTimeout(done, ms);
    window.addEventListener("online", done);
    document.addEventListener("visibilitychange", visible);
  });
}
