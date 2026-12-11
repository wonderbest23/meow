import { SETTINGS_TARGETS, isSettingsTarget, settingsLinkCard } from "../agent/connection-settings";
import { findConnection } from "../agent/connections";
import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool } from "./tools";
import { CARD_LEAD } from "./card-text";

/*
 * 설정 여는 카드(R6 — 저장소 밖 명세 03 119 · 253줄) — 금고 · 연결 권한 · 연결 공유 · 공개 범위 · 계정 보호는 AI 가 바꾸지 못한다.
 * 손님이 채팅으로 바꿔 달라고 하면 AI 는 이 도구로 '그 설정 화면을 여는 카드' 하나만 낸다(바꾸는 도구는 어디에도 없다 — lib/agent/connection-settings.ts AI_FORBIDDEN_SETTING_ACTIONS).
 * 운영자 + 스위치 AGENT_CONNECTION_SETTINGS_ENABLED 일 때만(context.settingsCards). 카드를 내면 차례가 끝난다 — 바꾸는 것은 손님 손.
 */
export const SETTINGS_TOOLS: TalkTool[] = [{
  name: "open_settings", status: "ready", activity: STATUS_WORDS.command,
  ends: (result) => (result as { status?: unknown } | null)?.status === "shown",
  available: (context) => context.settingsCards === true,
  when: "the founder asks you to change a privacy or security setting: what a connected app may do on its own (읽기 · 쓰기와 지우기 × 바로 하기 · 먼저 묻기 · 하지 않기), whether things learned from a connected app may be told to other people, saved logins (금고), how much you may tell a person (공개 범위), two-step sign-in or signed-in devices",
  description: `You cannot change these settings yourself - only the founder can, on the settings screen. Show a card that opens the right screen. Pass \`target\`: ${Object.keys(SETTINGS_TARGETS).join(" | ")} (connection = what a connected app may do; sharing = telling others what you learned from a connected app; vault = saved logins; people_level = how much you may tell a person; protection = two-step sign-in and signed-in devices). Pass \`connection\` (a connection id like naver, coupang-wing, instagram) only when the founder named one app. After this say one short sentence that they can change it on the screen the card opens. Never say you changed it.`,
  input_schema: { type: "object", properties: { target: { type: "string", enum: Object.keys(SETTINGS_TARGETS) }, connection: { type: "string" } }, required: ["target"] },
  async run(context, input, callId) {
    if (context.settingsCards !== true) return { error: "settings cards are not available for this account" };
    if (!isSettingsTarget(input.target)) return { status: "refused", error: `target must be one of ${Object.keys(SETTINGS_TARGETS).join(", ")}` };
    const connection = typeof input.connection === "string" && findConnection(input.connection) ? input.connection : null;
    const card = settingsLinkCard(input.target, callId, connection);
    context.emit({ type: "card", card });
    context.turn?.say.push(CARD_LEAD.settings);
    return { status: "shown", title: card.title, note: "You did not change anything. The founder changes it on the screen the card opens. Your turn ends here." };
  },
}];
