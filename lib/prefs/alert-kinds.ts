/*
 * 알림 종류 다섯 칸 — 내 설정 › 알림 맨 위 묶음(app/plan/my/AlertKinds.tsx). 2026-12-06 참고 앱 행동 표 [알림 설정]과 같은 다섯 칸, 문구는 우리 말.
 * 기기 알림이 아직 꺼져 있어도 줄과 저장이 있다. 저장은 이 기기(localStorage — 사람 탭 lib/people/store.ts 와 같은 길) · 운영 DB 표는 바꾸지 않는다.
 * 보내는 쪽은 alertKindOn 한 함수로 판단한다('알림 받기'가 꺼지면 모두 꺼짐). 규칙 시험: scripts/alert-kinds.test.ts · scripts/ui-rules.d/alert-kinds.mjs
 * needs: 그 줄이 속한 기능의 스위치 이름(lib/people/friends-config.ts 와 같은 글자). 꺼진 기능의 줄은 그리지 않는다 — 거르는 곳은 shownAlertKinds 하나(2026-12-20 마지막 다듬기:
 *   친구 기능이 꺼진 화면에도 친구 줄이 보였다 · 규칙 시험 scripts/rule-final-ui-pass.test.ts U4). 스위치 값은 서버(알림 화면)가 읽어 넘긴다.
 */
export const ALERT_KINDS = [
  { id: "allow", group: "main", label: "알림 받기", line: "끄면 아래 알림을 모두 보내지 않아요" },
  { id: "friendAsk", group: "friend", label: "친구 신청", line: "누가 친구를 신청하면 알려요", needs: "PEOPLE_FRIENDS_ENABLED" },
  { id: "friendYes", group: "friend", label: "친구 신청 수락", line: "내 친구 신청을 받아 주면 알려요", needs: "PEOPLE_FRIENDS_ENABLED" },
  { id: "aiTalk", group: "talk", label: "다른 AI 와의 대화", line: "다른 사람의 AI 와 이야기가 오가면 알려요", needs: "PEOPLE_AGENT_CHAT_ENABLED" },
  { id: "morning", group: "talk", label: "아침 인사 · 하루 준비", line: "아침마다 안부와 오늘 챙길 일을 알려요" },
] as const;
/** 알림 화면의 묶음 차례(2차 시안 2026-12-16) — "main"(알림 받기)은 맨 위 대표 카드, 나머지는 이름 있는 묶음(이름은 lib/i18n 의 alerts.group.*) */
export const ALERT_KIND_GROUPS = ["friend", "talk"] as const;
export type AlertKindId = (typeof ALERT_KINDS)[number]["id"];
export type AlertKind = (typeof ALERT_KINDS)[number];
/** 줄이 기다리는 기능 스위치 이름 */
export type AlertKindSwitch = Extract<AlertKind, { needs: string }>["needs"];
/** 보이는 줄 — 기능 스위치가 켜진 줄만(스위치가 없는 줄은 늘). 거르는 곳은 여기 하나 */
export const shownAlertKinds = (on: (env: AlertKindSwitch) => boolean): AlertKind[] =>
  ALERT_KINDS.filter((kind) => !("needs" in kind) || on(kind.needs));
export type AlertKindPrefs = Record<AlertKindId, boolean>;
/** 이 기기 저장 칸 이름 */
export const ALERT_KINDS_KEY = "oneulstart:alert-kinds:v1";
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

/** 기본 — 모두 켜짐 */
export const defaultAlertKinds = (): AlertKindPrefs => Object.fromEntries(ALERT_KINDS.map((kind) => [kind.id, true])) as AlertKindPrefs;

/** 저장값 → 다섯 칸. 모르는 칸은 버리고, 참/거짓이 아닌 값 · 깨진 값은 기본 */
export function cleanAlertKinds(raw: unknown): AlertKindPrefs {
  const base = defaultAlertKinds();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const value = raw as Record<string, unknown>;
  for (const kind of ALERT_KINDS) if (typeof value[kind.id] === "boolean") base[kind.id] = value[kind.id] as boolean;
  return base;
}

export function readAlertKinds(storage: Storage | null): AlertKindPrefs {
  if (!storage) return defaultAlertKinds();
  try { return cleanAlertKinds(JSON.parse(storage.getItem(ALERT_KINDS_KEY) ?? "null")); } catch { return defaultAlertKinds(); }
}
/** 저장 — 됐으면 true. 저장 칸이 없거나 막히면 false(화면이 앞 값으로 되돌린다) */
export function writeAlertKinds(storage: Storage | null, prefs: AlertKindPrefs): boolean {
  if (!storage) return false;
  try { storage.setItem(ALERT_KINDS_KEY, JSON.stringify(cleanAlertKinds(prefs))); return true; } catch { return false; }
}

/** '알림 받기'가 꺼지면 나머지 칸은 잠근다(값은 그대로) */
export const alertKindLocked = (prefs: AlertKindPrefs, id: AlertKindId) => id !== "allow" && !prefs.allow;
/** 이 종류의 알림을 보내도 되나 — 보내는 쪽 판단은 이 함수 하나 */
export const alertKindOn = (prefs: AlertKindPrefs, id: AlertKindId) => prefs.allow && prefs[id];
