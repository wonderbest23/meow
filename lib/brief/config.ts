/*
 * 아침 챙김 설정 — 환경값 이름과 기본값을 한 곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_MORNING_BRIEF_ENABLED  "1" 일 때만 아침 챙김이 돈다. 없으면 5분 실행 길도 아무것도 하지 않는다(계정 목록 · DB 를 읽지도 않는다)
 * 사장님 2026-12-22: "매일 아침 채팅안쳐도 알아서 사업 다 뒤져서 오늘뭐해야하는지 니가놓친게 있는지없는지 찾아주는 것도 필요해".
 * 규칙 시험: scripts/rule-morning-brief.test.ts
 */
type Env = Record<string, string | undefined>;

export const TALK_MORNING_BRIEF_ENABLED_ENV = "TALK_MORNING_BRIEF_ENABLED";
export const morningBriefEnabled = (env: Env = process.env) => env[TALK_MORNING_BRIEF_ENABLED_ENV]?.trim() === "1";

/*
 *   hourKst        보내는 시각 — 한국 시간 8시대(08:00~08:59)에 도는 5분 실행만 일한다
 *   slotMinutes    5분 실행 한 번이 한 쪽 — 8시대의 열두 번이 계정 목록을 한 쪽씩 나눠 맡는다(한 계정은 하루에 한 번만 만난다)
 *   perSweep       한 쪽의 계정 수(5분 실행 한 번이 읽는 양을 묶는다 — 하루에 perSweep × 12 계정까지)
 *   maxLines       말 하나의 줄 수 상한
 *   taxDays        세금 마감 줄이 살아 있는 기간(며칠 앞부터 말에 실릴 수 있나) — 날짜 표의 가장 이른 날
 *   lookbackMs     '지난 아침 뒤'로 보는 길이 — 못 끝낸 예약은 이 안에 끝난 것만
 *   runsPerSchedule 예약 하나에서 읽는 최근 실행 수 · inquiryLimit 읽는 문의 수
 */
/*
 * 보낼 까닭의 날짜 표(한 곳) — 같은 줄을 매일 되풀이하지 않는다. 말은 '보낼 까닭'이 있는 줄이 하나라도 있는 날에만 남기고, 남길 때는 살아 있는 줄을 모두 담는다.
 * 까닭은 상태를 새로 저장하지 않고 날짜로만 정한다(날 수는 오늘 아침 8시에서 센다 — 5분 칸이 달라도 같은 날은 한 번만 맞는다).
 *   taxDaysLeft    세금 마감까지 남은 날이 이 가운데 하나인 아침
 *   inquiryDays    가장 오래된 처리 전 문의가 온 뒤 이만큼 지난 아침(새로 온 문의가 있는 아침은 늘 까닭)
 *   siteDays       초안 홈페이지를 마지막으로 고친 뒤 이만큼 지난 아침(고친 시각을 모르면 까닭이 아니다)
 * 확인을 기다리는 예약은 늘 까닭(하루 뒤 멈춘다) · 못 끝낸 예약은 지난 하루 안에 끝난 것만 줄이 되므로 늘 까닭.
 */
export const BRIEF_DUE = { taxDaysLeft: [7, 3, 1, 0], inquiryDays: [3, 7], siteDays: [1, 3, 7] } as const;

export const BRIEF = { hourKst: 8, slotMinutes: 5, perSweep: 20, maxLines: 5, taxDays: Math.max(...BRIEF_DUE.taxDaysLeft), lookbackMs: 24 * 60 * 60_000, runsPerSchedule: 3, inquiryLimit: 300 } as const;
