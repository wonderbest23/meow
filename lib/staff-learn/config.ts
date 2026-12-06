/*
 * 직원 연결 2단계 — 한 번 보고 따라 하기(보여 주며 가르치기). 설정 · 상한 · 화면 글은 이 파일 한 곳.
 *   STAFF_LEARN_ENABLED   "1" 일 때만 연다(기본 꺼짐 · 운영 설정 wrangler.jsonc 에 넣지 않았다). 켜지면 로그인한 모든 계정(gate.sees — lib/access/feature-gates.ts (가))
 * 흐름: 사람 탭 [업무 가르치기] → 서버 브라우저(작업 서버 learn 작업 — AI 를 부르지 않는다)에서 사람이 평소처럼 한 번 → [다 했어요]
 *   → 작업 서버가 넘겨받기 입력마다 '무엇을 눌렀나 · 어느 칸에 넣었나'를 이름으로만 적어 둔다(lib/staff-learn/record.ts — 좌표 · 화면 그림 · 비밀 칸 값 · 붙여 넣은 글 없음)
 *   → 오늘창업 서버가 한 번 받아 코드가 업무 절차 초안으로 짓는다(lib/staff-learn/draft.ts — AI 0번) → 기존 표 playbooks 에 초안(draft)으로
 *   → 사장님이 [이대로 쓰기]를 눌러야 확정(active). 초안은 실행되지 않는다. 실행 · 예약은 3단계.
 * 화면 글은 번역 표(lib/i18n/messages/*.ts 의 learn.* 열쇠) — 화면은 app/plan/people/learn · 사람 탭 입구 app/plan/people/LearnEntry.tsx
 * 규칙 시험: scripts/staff-learn.test.ts
 */
type Env = Record<string, string | undefined>;

export const STAFF_LEARN_ENV = "STAFF_LEARN_ENABLED";
/** 사람 탭 입구 · 목록 화면 */
export const LEARN_HREF = "/plan/people/learn";
export const learnItemHref = (id: string) => `${LEARN_HREF}/${encodeURIComponent(id)}`;

export const LEARN_LIMITS = {
  /** 한 번 보여 주기의 기록 줄 상한(넘치면 뒤는 버리고 truncated) */
  events: 200,
  /** 초안 걸음 상한(첫 화면 열기 빼고) */
  steps: 40,
  /** 보이는 이름 · 칸 이름 글자 상한 */
  label: 40,
  /** 칸에 넣은 값(가린 뒤) 글자 상한 */
  value: 80,
  /** 화면 주소(사이트 + 경로, 가린 뒤) 글자 상한 */
  page: 120,
  /** 절차 이름 · 걸음 한 줄 글자 상한 */
  name: 40,
  line: 160,
  /** 작업 서버가 기록을 들고 있는 시간 — 오늘창업 서버가 한 번 받아 가면 바로 지운다 */
  keepMs: 30 * 60_000,
  /** 계정 하나의 '보여 주며 배운' 절차 수 */
  perAccount: 30,
  /** 기록 몸통 글자 상한(오늘창업 서버가 받는 크기) */
  bodyBytes: 64_000,
} as const;

/** 초안에 늘 들어가는 멈출 조건(설계 13 의 4-2 — 예약 초안 lib/schedule/service.ts 와 같은 글) */
export const STOP_ALWAYS = "처음 보는 화면 · 값이면 멈춤";

export const staffLearnEnabled = (env: Env = process.env) => env[STAFF_LEARN_ENV] === "1";
/** 보여도 되는가 — 문이 준 판정(로그인한 모든 계정 = gate.sees) + 스위치 "1" */
export const staffLearnOn = (input: { sees: boolean; env?: Env }) => input.sees === true && staffLearnEnabled(input.env ?? process.env);
