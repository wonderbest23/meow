import { WEEKDAY_NAMES, type ScheduleRule } from "../schedule/rule";
import { talkAskHref, type TalkAskKey } from "./asks";
import { kstDay, memoryDayLabel } from "./memory-view";

/*
 * 대화 상대 프로필(3칸)의 글 · 묶음 — 화면(브라우저)과 서버가 같이 쓴다. 가져오는 것은 순수 모듈(lib/schedule/rule.ts · ./asks · ./memory-view)뿐.
 * 근거: 참고 앱 실측(저장소 밖 명세 10 의 12-2 · 캡처 12-2-a ~ 12-2-f · 2026-12-06 화면 실측 058 ~ 090, 값 표 lib/measured/registry.json profile/*).
 *   칸 셋     한 일(목록 아이콘) · 예약한 작업(시계) · 기억(공책) — 들어가면 첫 칸(한 일)이 골라져 있다(캡처 12-2-a). 주소 ?tab= 으로 다른 칸을 열 수 있다(상세에서 ← 로 돌아올 때 그 칸).
 *   예약 줄   '매일 오전 7:24 · 9시간 뒤 실행' 꼴(구현(실측)) — 시각은 'a h:mm', 남은 때는 반올림 시간.
 *             매주 · 매달: 우리 예약 글(lib/schedule/rule.ts ruleLine)의 낱말 + 실측 시각 모양(구현(대입: 실측 '매일' 줄)).
 *             30분 안 → 'N분 뒤 실행' · 24시간 넘게 → 'N일 뒤 실행'(구현(대입: 실측 'N시간 뒤 실행' 꼴의 단위만 바꿈)).
 *   묶음      켜진 반복 예약은 '반복' 묶음(구현(실측)). 한 번만 하는 예약은 '한 번' 묶음(구현(대입: 실측 '반복' 라벨 모양)) — 줄은 '12월 6일 오후 3:00 · …'.
 *             멈춘 예약은 맨 아래 '멈춤' 묶음으로 옮겨 가고 줄은 하는 때만(구현(실측 079)).
 *             아래에 '추천' 묶음(구현(실측): 이모지 + 이름 + 회색 설명 + 오른쪽 +) — 3개, 내용은 우리 일감. + 는 대화 입력창에 그 문장을 초안으로 넣는다
 *             (구현(앱 코드: 추천 일감 → open_character_room_with_draft, 명세 05 [확인]) — 둘러보기 [시작]과 같은 길 · ?ask=).
 *   이모지    예약 카드 '이모지 + 이름'(구현(실측)) — AI 가 초안에 고른 이모지(draft_schedule emoji), 없으면 ⏰(구현(대입)).
 *   한 일     '에이전트가 스스로 한 일'(system_owned_actions, 명세 05 [확인]) = 예약 실행 기록(lib/schedule/notices.ts 활동 줄). 카드는 예약 카드 모양(구현(대입: 실측 예약 카드)).
 *   고치기    참고 앱은 ⋮ → 수정을 누르면 폼 대신 대화로 돌아가 AI 가 먼저 말풍선 둘(지금 설정 · 무엇을 바꿀지 묻기)을 보낸다(캡처 12-2-f · 실측 062).
 *             우리는 AI 를 부르지 않고 예약 값으로 같은 두 말풍선을 쓴다(빈 줄 = 말풍선 경계, lib/talk/bubbles.ts). 바꾸는 말은 손님이 하고, AI 는 replaces 로 새 초안 → 손님이 [예약하기].
 *   ⋮ 메뉴    세 줄 — 고치기 · 멈추기(멈췄으면 다시 켜기) · 지우기(구현(실측 077)). 멈추기는 확인 없이 바로, 지우기는 확인 창(scheduleDeleteText) 뒤에만.
 *   실행 기록 상세 아래 회차 목록(날짜 · 얼마 전 — 구현(실측 069)) → 회차 하나 = 시작 · 걸음 · 걸린 시간 줄(구현(실측 070 의 세 줄 역할 · 글은 저장된 기록 줄)).
 *   달력      기억 칸 머리 달력 단추 → 화면 안 달력(이번 달부터 지난 달로) · 날마다 개수 · 개수 있는 날만 누른다 → 그날 기억만(구현(실측 088 · 089)).
 * 규칙 시험: scripts/talk-profile-tabs.test.ts
 */
export const PROFILE_TABS = ["done", "scheduled", "memory"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export const PROFILE_TAB_PARAM = "tab";
/** 주소의 칸 이름 — 모르는 값이면 첫 칸(한 일) */
export const profileTab = (raw: unknown): ProfileTab => (typeof raw === "string" && (PROFILE_TABS as readonly string[]).includes(raw) ? raw as ProfileTab : "done");
export const profileHref = (tab: ProfileTab) => (tab === "done" ? "/plan/talk/profile" : `/plan/talk/profile?${PROFILE_TAB_PARAM}=${tab}`);
export const scheduleDetailHref = (id: string) => `/plan/talk/profile/schedule/${encodeURIComponent(id)}`;
/** 고치기 — 대화로 돌아가며 싣는 열쇠(주소에는 예약 번호만, 글은 서버 값으로 만든다) */
export const TALK_SCHEDULE_EDIT_PARAM = "schedule-edit";
export const SCHEDULE_ID = /^[A-Za-z0-9-]{1,64}$/;
export const scheduleEditHref = (id: string) => `/plan/talk?${TALK_SCHEDULE_EDIT_PARAM}=${encodeURIComponent(id)}`;

/** 'a h:mm' — 실측 '오전 7:24'(대화 날짜 줄과 같은 모양) */
export function profileClock(at: string): string {
  const [h, m] = at.split(":").map(Number);
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(m).padStart(2, "0")}`;
}

const KST = 9 * 3_600_000;
/** 'a h:mm' — 한국 시각 */
const profileTime = (iso: string) => { const at = new Date(Date.parse(iso) + KST); return profileClock(`${at.getUTCHours()}:${at.getUTCMinutes()}`); };
/** '12월 6일 오후 3:00' — 한국 시각 */
export function profileDate(iso: string): string {
  const at = new Date(Date.parse(iso) + KST);
  return `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일 ${profileClock(`${at.getUTCHours()}:${at.getUTCMinutes()}`)}`;
}

/** 하는 때 — 실측 '매일 오전 7:24'. 한 번만 하는 예약은 null(→ profileOnceLine) */
export function profileRuleLine(rule: ScheduleRule): string | null {
  const time = profileClock(rule.at);
  const until = rule.until ? ` · ${Number(rule.until.slice(5, 7))}월 ${Number(rule.until.slice(8, 10))}일까지` : "";
  if (rule.freq === "daily") return `매일 ${time}${until}`;
  if (rule.freq === "weekly") return `매주 ${(rule.days ?? []).map((day) => WEEKDAY_NAMES[day]).join(" · ")} ${time}${until}`;
  if (rule.freq === "monthly") return `매달 ${rule.monthday}일 ${time}${until}`;
  return null;
}

/** 한 번만 하는 예약의 하는 때 — '12월 6일 오후 3:00'(다음 실행 시각), 이미 지났으면 '한 번 · 오후 3:00' */
export const profileOnceLine = (rule: ScheduleRule, nextRunAt: string | null) => (nextRunAt ? profileDate(nextRunAt) : `한 번 · ${profileClock(rule.at)}`);

const MINUTE = 60_000, HOUR = 3_600_000;
/** 남은 때 — 실측 '9시간 뒤 실행'(22:32 에 본 매일 7:24 → 8시간 52분 → 9: 반올림). 30분 안은 분 · 24시간 넘게는 일(대입) */
export function profileUntil(nextRunAt: string | null, now: number): string | null {
  if (!nextRunAt) return null;
  const left = Date.parse(nextRunAt) - now;
  if (!Number.isFinite(left) || left < 0) return null;
  if (left < HOUR / 2) return `${Math.max(1, Math.round(left / MINUTE))}분 뒤 실행`;
  const hours = Math.round(left / HOUR);
  return hours < 24 ? `${hours}시간 뒤 실행` : `${Math.round(left / (24 * HOUR))}일 뒤 실행`;
}

export const SCHEDULE_EMOJI_DEFAULT = "⏰";
export type ProfileSchedule = { id: string; name: string; task: string; when: string; on: boolean; nextRunAt: string | null; group: "repeat" | "once"; emoji: string };
/** 저장소 줄 → 목록 줄. 초안은 뺀다. 만든 차례 그대로 */
export function profileSchedules(entries: ReadonlyArray<{ playbook: { name: string; body: { task: string; emoji?: string | null } }; schedule: { id: string; status: string; rule: ScheduleRule; nextRunAt: string | null } }>): ProfileSchedule[] {
  return entries.flatMap((entry) => {
    if (entry.schedule.status === "draft") return [];
    const repeat = profileRuleLine(entry.schedule.rule);
    const when = repeat ?? profileOnceLine(entry.schedule.rule, entry.schedule.nextRunAt);
    return [{ id: entry.schedule.id, name: entry.playbook.name, task: entry.playbook.body.task, when, on: entry.schedule.status === "active", nextRunAt: entry.schedule.nextRunAt, group: repeat ? "repeat" as const : "once" as const, emoji: entry.playbook.body.emoji || SCHEDULE_EMOJI_DEFAULT }];
  });
}

/** 추천 묶음 — 실측 3개(역할: 메일 확인 · 소식 정리 · 주말 아이디어). 내용은 오늘창업 일감, + = 대화 입력창 초안(?ask=) */
export const PROFILE_RECOMMENDED: ReadonlyArray<{ ask: TalkAskKey; emoji: string; name: string; text: string }> = [
  { ask: "schedFunding", emoji: "📰", name: "지원사업 소식 정리", text: "매주 월요일 아침, 새 창업 지원사업 공고를 찾아 정리해요" },
  { ask: "schedSales", emoji: "📊", name: "매출 · 지출 정리", text: "매주 월요일, 지난주 매출과 지출을 한눈에 정리해요" },
  { ask: "schedWeekend", emoji: "💡", name: "주말 아이디어", text: "금요일 저녁, 주말에 해 볼 홍보 아이디어 세 가지를 골라요" },
];
export const profileRecommendHref = (ask: TalkAskKey) => talkAskHref(ask);
/** 묶음 제목 옆 +(만들기) — 입력창에 '새 예약을 만들고 싶다'는 문장을 초안으로(보내지 않는다 — 실측 080). AI 가 무엇을 언제 할지 묻는다 */
export const PROFILE_CREATE_ASK: TalkAskKey = "schedCreate";

export type ProfileDoneItem = { id: string; title: string; line: string; href: string; at: string };
/** 한 일 — 예약 실행 기록(활동 줄) → 카드. 최신이 위(저장소 차례 그대로). 날짜는 묶음 줄이 말하고 카드 줄은 '시각 · 한 일' */
export const profileDoneItems = (rows: ReadonlyArray<{ id: string; title: string; line: string; href: string; createdAt: string }>): ProfileDoneItem[] =>
  rows.map((row) => ({ id: row.id, title: row.title, line: `${profileTime(row.createdAt)} · ${row.line}`, href: row.href, at: row.createdAt }));
/** 한 일 날짜 묶음 — 기억 칸과 같은 묶음 줄(오늘 · 어제 · yyyy. M. d — 실측 042 '어제'). 온 순서 그대로 묶는다 */
export function profileDoneGroups(items: ReadonlyArray<ProfileDoneItem>, now: number): Array<{ label: string; items: ProfileDoneItem[] }> {
  const groups: Array<{ label: string; items: ProfileDoneItem[] }> = [];
  for (const item of items) {
    const label = memoryDayLabel(item.at, now), last = groups.at(-1);
    if (last && last.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  return groups;
}

/** 예약 묶음 — 켜진 반복 → 켜진 한 번 → 멈춘 예약(실측 079: 멈추면 아래 묶음으로 옮겨 간다). 빈 묶음은 뺀다 */
export const PROFILE_GROUPS = ["repeat", "once", "paused"] as const;
export type ProfileGroup = (typeof PROFILE_GROUPS)[number];
export function profileScheduleGroups(items: ReadonlyArray<ProfileSchedule>): Array<{ id: ProfileGroup; rows: ProfileSchedule[] }> {
  return PROFILE_GROUPS.map((id) => ({ id, rows: items.filter((item) => (item.on ? item.group : "paused") === id) })).filter((group) => group.rows.length > 0);
}

/** 카드 둘째 줄 — 켜져 있으면 '하는 때 · 남은 때', 멈췄으면 하는 때만 */
export const profileScheduleLine = (item: Pick<ProfileSchedule, "when" | "on" | "nextRunAt">, now: number) => {
  const left = item.on ? profileUntil(item.nextRunAt, now) : null;
  return left ? `${item.when} · ${left}` : item.when;
};

const lastHangul = (word: string) => { const code = word.replace(/[\s'"‘’“”.,!?…·]+$/u, "").slice(-1).codePointAt(0) ?? 0; return code >= 0xac00 && code <= 0xd7a3 ? code - 0xac00 : null; };
const eun = (word: string) => { const code = lastHangul(word); return `${word}${code !== null && code % 28 !== 0 ? "은" : "는"}`; };
/**
 * 고치기를 누른 뒤 AI 가 먼저 보내는 두 말풍선(손님 말풍선 없음) — ① 지금 설정 ② 무엇을 바꿀지 묻는다(역할만 실측 062, 글은 우리 말).
 * 빈 줄로 나눠 말풍선 둘이 된다. line = 예약 글(lib/schedule/rule.ts ruleLine — 말로 읽히는 모양)
 */
export function scheduleEditText(action: { name: string; task: string; line: string }): string {
  return `지금 ${eun(`‘${action.name}’`)} ${action.line}에 ‘${action.task}’ 하도록 되어 있어요.\n\n시간이나 하는 일 가운데 무엇을 바꿔 드릴까요?`;
}

/** 확인 창 글 — 이름을 따옴표로 묶어 무엇을 지우는지 말한다(실측 073 꼴 · 우리 말) */
export const scheduleDeleteText = (name: string) => `‘${name}’ 예약을 지울까요?`;
export const memoryDeleteText = (title: string) => `‘${title}’ 기억을 지울까요?`;

/* ───────── 실행 기록(상세 아래 회차 목록 → 회차 하나) ───────── */
/** 상세에 보이는 회차 수(최신부터) */
export const PROFILE_RUNS_SHOWN = 20;
type RunLike = { id: string; startedAt: string; endedAt: string | null; log: ReadonlyArray<{ at: string; line: string }> };
export const profileRunHref = (scheduleId: string, runId: string) => `${scheduleDetailHref(scheduleId)}/run/${encodeURIComponent(runId)}`;
/** 'yyyy년 M월 d일' — 한국 날짜 'YYYY-MM-DD' 를 받는다(실측 069 · 089 꼴) */
export const memoryFullDate = (day: string) => `${Number(day.slice(0, 4))}년 ${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
/** 얼마 전 — 1분 안 '방금 전' · 분 · 시간 · 일(내림) */
export function profileAgo(iso: string, now: number): string {
  const gone = now - Date.parse(iso);
  if (!Number.isFinite(gone) || gone < MINUTE) return "방금 전";
  if (gone < HOUR) return `${Math.floor(gone / MINUTE)}분 전`;
  if (gone < 24 * HOUR) return `${Math.floor(gone / HOUR)}시간 전`;
  return `${Math.floor(gone / (24 * HOUR))}일 전`;
}
/** 걸린 때 — '6초' · '1분 5초' · '1시간 2분' */
export function profileElapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.floor(seconds / 60), rest = seconds % 60;
  if (minutes < 60) return rest ? `${minutes}분 ${rest}초` : `${minutes}분`;
  const hours = Math.floor(minutes / 60), left = minutes % 60;
  return left ? `${hours}시간 ${left}분` : `${hours}시간`;
}
/** 상세의 회차 줄 — 날짜 · 얼마 전 · 회차 화면 주소. 받은 차례(최신이 위) 그대로 */
export const profileRunRows = (runs: ReadonlyArray<RunLike>, now: number, scheduleId: string) =>
  runs.map((run) => ({ id: run.id, date: memoryFullDate(kstDay(run.startedAt)), ago: profileAgo(run.startedAt, now), href: profileRunHref(scheduleId, run.id) }));
/** 회차 하나 — 제목(날짜) + 줄: 첫 기록 줄(시작) → 나머지 기록 줄(걸음) → 걸린 시간 한 줄(끝나지 않았으면 '아직 하고 있어요') */
export function profileRunLog(run: RunLike): { title: string; lines: Array<{ kind: "start" | "step" | "end"; text: string }> } {
  const [first, ...rest] = run.log;
  const ended = run.endedAt ? Date.parse(run.endedAt) - Date.parse(run.startedAt) : null;
  return {
    title: memoryFullDate(kstDay(run.startedAt)),
    lines: [
      ...(first ? [{ kind: "start" as const, text: first.line }] : []),
      ...rest.map((step) => ({ kind: "step" as const, text: step.line })),
      { kind: "end" as const, text: ended !== null && Number.isFinite(ended) ? `${profileElapsed(ended)} 걸렸어요` : "아직 하고 있어요" },
    ],
  };
}

/* ───────── 달력(기억 칸) ───────── */
export type CalendarCell = { day: number; date: string; count: number; today: boolean };
/** 한 달의 주 줄 — 일요일 칸부터, 앞뒤 빈칸은 null. counts = 날짜별 개수(day_counts) */
export function calendarWeeks(month: string, counts: Readonly<Record<string, number>>, today: string): Array<Array<CalendarCell | null>> {
  const year = Number(month.slice(0, 4)), index = Number(month.slice(5, 7)) - 1;
  const lead = new Date(Date.UTC(year, index, 1)).getUTCDay(), days = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const cells: Array<CalendarCell | null> = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= days; day += 1) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    cells.push({ day, date, count: counts[date] ?? 0, today: date === today });
  }
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}
/** 보이는 달 — 이번 달부터 지난 달로 n 개('YYYY-MM') */
export function calendarMonths(today: string, count: number): string[] {
  const year = Number(today.slice(0, 4)), index = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: count }, (_, back) => { const at = new Date(Date.UTC(year, index - back, 1)); return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`; });
}
