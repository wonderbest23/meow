import { deviceBrowserPlugin, type DeviceBrowserPlugin } from "./bridge";

/*
 * 기기 길 로그인 카드 — 서버 브라우저를 막는 사이트(예: 오늘의집)는 일이 휴대폰 안 브라우저로 넘어간다. 그 길의 로그인 화면에서도 대화 안 아이디 · 비밀번호 카드가 먼저 뜬다.
 * 손님이 카드에 넣은 값은 이 함수가 앱 부품(mobile/plugins/device-browser — 이름 DeviceBrowser)에 곧바로 넘기고, 앱 부품이 휴대폰 안 화면에서 화면 스크립트의 card_login 을 돌린다
 * (lib/agent/device/page-agent.ts — 같은 사이트 묶음인지 확인 → 보이는 비밀번호 칸 하나와 같은 폼의 아이디 칸만 채움 → 그 폼의 로그인 단추 한 번).
 *   값이 가지 않는 곳: 작업 서버 · 엔진 · 두뇌 · 작업 기록 · 대화 기록 · 이 기기 저장소 · 로그 · 분석. 서버 길 카드의 잠근 상자(vault-login/transit.ts)도 쓰지 않는다.
 *   작업 서버는 이 걸음을 보낼 수 없다(protocol.ts DEVICE_OPS 에 없다). 앱 부품은 손님 차례에만 받는다(앱 부품 run — 아니면 why "turn").
 *   돌려주는 것은 ok · why 뿐(화면 스크립트의 답에서 표에 있는 까닭만). 넣은 값은 돌려주지 않고, 이 함수도 들고 있지 않는다.
 * 손님은 이 뒤 [다 했어요](값 없는 답)만 작업 서버에 보낸다 — 엔진이 화면을 다시 읽어 로그인이 됐는지 본다(runner.ts handedBack · pause).
 * 규칙 시험: scripts/device-login-card.test.ts
 */
export const CARD_LOGIN_OP = "card_login";

/** 화면 스크립트 · 앱 부품이 내는 까닭(이 밖은 failed) */
export const CARD_LOGIN_WHYS = ["site", "nopassword", "many", "readonly", "noform", "noid", "nobutton", "args", "turn", "op", "failed"] as const;
export type CardLoginWhy = (typeof CARD_LOGIN_WHYS)[number];
export type CardLoginResult = { ok: true } | { ok: false; why: CardLoginWhy };

/** 카드에 보이는 한 줄 — 넣지 못했을 때 */
export function cardLoginLine(why: CardLoginWhy): string {
  if (why === "site") return "지금 화면이 이 사이트의 로그인 화면이 아니에요. '다른 방법으로 로그인'으로 화면에서 직접 해 주세요.";
  if (why === "nopassword" || why === "many" || why === "noform" || why === "noid" || why === "nobutton" || why === "readonly") return "화면에서 로그인 칸을 찾지 못했어요. '다른 방법으로 로그인'으로 화면에서 직접 해 주세요.";
  if (why === "turn") return "잠시 뒤 다시 눌러 주세요.";
  if (why === "op") return "이 앱 버전에서는 카드로 넣을 수 없어요. 앱을 새로 받거나 화면에서 직접 로그인해 주세요.";
  return "지금은 넣지 못했어요. 다시 눌러 주세요.";
}

const asWhy = (value: unknown): CardLoginWhy => (CARD_LOGIN_WHYS as readonly unknown[]).includes(value) ? value as CardLoginWhy : "failed";

/** 손님이 카드에 넣은 아이디 · 비밀번호를 휴대폰 안 화면에 넣고 로그인 단추를 누른다 — 답은 ok · why 만. plugin 은 시험이 바꿔 낀다(없으면 앱 안의 부품, 웹 · 예전 앱이면 failed) */
export async function cardLoginOnDevice(site: string, username: string, password: string, plugin: DeviceBrowserPlugin | null = deviceBrowserPlugin()): Promise<CardLoginResult> {
  if (!plugin || !site || !password) return { ok: false, why: plugin ? "args" : "failed" };
  try {
    const reply = await plugin.run({ op: CARD_LOGIN_OP, args: { site, username, password } });
    if (reply?.paused) return { ok: false, why: "turn" };
    let answer: unknown = null;
    try { answer = typeof reply?.result === "string" ? JSON.parse(reply.result) as unknown : null; } catch { answer = null; }
    const out = answer && typeof answer === "object" ? answer as { ok?: unknown; why?: unknown } : null;
    if (out?.ok === true) return { ok: true };
    return { ok: false, why: asWhy(out?.why) };
  } catch { return { ok: false, why: "failed" }; }
}
