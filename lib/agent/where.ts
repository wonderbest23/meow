import { DEVICE_LIMITS } from "./device/protocol";

/*
 * 맡긴 일을 어디서 돌릴지 — 표 하나(WHERE_TABLE) + 순수 함수 하나(whereToRun). 위에서부터 처음 맞는 줄이 답이다.
 *   device  손님 휴대폰 안 브라우저(우리 앱 안 브라우저 — lib/agent/device). 엔진 · 두뇌 · 안전 검사는 서버 브라우저와 같고 드라이버만 다르다
 *   server  서버 브라우저(작업 서버의 크롬)
 * 휴대폰 안으로 보내는 줄은 이름 붙은 목록(DEVICE_ROWS)뿐 — 마지막 줄(나머지 모두)은 서버(scripts/server-first-device-life.test.ts 1).
 * 사장님 방향(2026-12-06): 고를 수 있으면 휴대폰 안 먼저 — 서버 조작은 차단 · 보안문자 · 비밀번호 금고 · 2단계 인증 넘기기에 힘이 많이 든다.
 * → 2026-12-08 사장님 실기기 확인으로 바뀜: 휴대폰 안 일은 금고가 없어(scripts/agent-runner/remote/core.ts — 기기 일은 sealed · vaultLogin 없음) 로그인이 늘 브라우저 화면 넘겨받기가 됐다.
 *   로그인은 대화 안 카드가 먼저(아이디 · 비밀번호 금고 카드 · 간편인증 고르기 — 참고 앱 실측: 대화 안 로그인 카드 먼저, QR 은 브라우저 카드). 그래서 지금 보는 일의 기본은 서버(card-first),
 *   휴대폰 안은 서버 브라우저를 막은 사이트(server-blocked)와 카드로 안 되는 로그인(QR · 앱 넘김 — 서버가 만나면 phoneNext 로 휴대폰 안으로 이어 감)에만. 규칙 시험: scripts/login-card-first.test.ts
 * 서버는 휴대폰이 못 하는 일 — 앱이 닫혀 있어도 도는 예약한 일 · 오래 걸리는 일 · 조건 감시 — 과 서버에 저장된 로그인으로 손님 손 없이 할 수 있는 일에 쓴다.
 *
 * 이 표가 정하지 않는 것
 *   문     기기 길을 여는 조건(스위치 DEVICE_BROWSER_ENABLED · 운영자 · 서버 계정 · 앱 부품)은 lib/talk/continue.ts talkDeviceBrowser · lib/agent/remote/service.ts 가 정한다.
 *          이 표는 '문이 열려 있을 때 어디를 먼저 고르는가'만. 앱 밖이거나 문이 닫혀 있으면 표의 답은 언제나 server 라, 부르는 쪽은 그때 표를 부르지 않고 예전 길 그대로 간다
 *   사이트  사이트마다 되나/안 되나 · 막힌 뒤 다음 길은 lib/agent/site-routes.ts — 여기는 그 줄의 '휴대폰 안 브라우저 칸이 열려 있는가' 하나만 입력으로 받는다
 *   안전   비밀 칸에 넣지 않음 · 손님이 화면을 만지면 멈춤 · 결제 · 송금 · 서명처럼 표(guard.ts IRREVERSIBLE_TABLE)의 hand 단추는 손님이 누름 — 어디서 돌든 같은 엔진 · 같은 검사(lib/agent/run/guard.ts). 이 표는 그것을 바꾸지 않는다
 * 이 파일은 작업 서버 이미지에도 들어간다(lib/agent 통째) — lib/agent 밖을 가져오지 않는다.
 * 규칙 시험: scripts/where-to-run.test.ts(모든 칸에 답 · 죽은 줄 없음 · 줄을 더하면 시험이 저절로 늘어남 · 문이 닫혀 있으면 예전과 한 글자도 같음)
 */

/**
 * 일의 종류
 *   now        손님이 지금 보고 있는 대화에서 바로 하는 일(대화의 start_work · 막힌 뒤 이어 가기)
 *   scheduled  예약한 일 — 손님이 앱을 보고 있지 않을 때 돈다(lib/schedule/turn.ts)
 *   long       오래 걸리거나 앱이 닫혀도 계속돼야 하는 일(지금은 이 종류를 내는 곳이 없다 — 생기면 여기로)
 *   watch      조건 감시(지금은 이 종류를 내는 곳이 없다 — 생기면 여기로)
 */
export const WORK_JOBS = ["now", "scheduled", "long", "watch"] as const;
export type WorkJob = (typeof WORK_JOBS)[number];

export type WhereInput = {
  /** 앱 안인가 — 앱이 '기기 브라우저 부품 있음'을 알렸다(웹 · 부품 없는 예전 앱은 false) */
  inApp: boolean;
  /** 기기 문이 열려 있는가 — 스위치 · 운영자 · 서버 계정(문 조건은 이 파일 밖) */
  door: boolean;
  job: WorkJob;
  /** 서버 쪽에 이 일에 쓸 저장된 로그인이 있는가 — 그 사이트를 연결해 둠(금고의 로그인 상태) · 본인확인이 있는 일에 본인확인 정보를 맡겨 둠 */
  serverLogin: boolean;
  /** 그 사이트가 서버 브라우저를 막은 적이 있는가 — 표로 아는 막힘(site-routes 의 서버 칸 닫힘) · 이번 일이 서버에서 막혀 끝남 */
  serverBlocked: boolean;
  /** 그 사이트에서 휴대폰 안 브라우저 길이 열려 있는가 — 사이트 표의 휴대폰 칸(은행 계좌 개설처럼 닫힌 곳이 있다) · 이미 기기에서 막혔으면 닫힘 */
  siteDevice: boolean;
  /** 휴대폰에만 있는 기능(휴대폰 카메라 · 연락처 · 휴대폰 안 앱 넘김 등)이 꼭 필요한 일인가 — 지금은 이 칸을 참으로 내는 곳이 없다(생기면 대화가 여기로) */
  phoneOnly: boolean;
};
/** 입력마다 가능한 값 — 시험이 이 목록의 모든 조합을 돌린다(값을 더하면 시험이 저절로 늘어난다) */
export const WHERE_INPUTS: { readonly [K in keyof WhereInput]: readonly WhereInput[K][] } = {
  inApp: [true, false], door: [true, false], job: WORK_JOBS, serverLogin: [true, false], serverBlocked: [true, false], siteDevice: [true, false], phoneOnly: [true, false],
};

export type WhereTo = "device" | "server";
/** 줄의 조건 — 적힌 칸만 본다(적히지 않은 칸은 무엇이든). job 은 그 가운데 하나 */
export type WhereWhen = { inApp?: boolean; door?: boolean; job?: readonly WorkJob[]; serverLogin?: boolean; serverBlocked?: boolean; siteDevice?: boolean; phoneOnly?: boolean };
export type WhereRow = { id: string; when: WhereWhen; where: WhereTo; /** 까닭 한 줄(기록용) */ why: string };

/** 어디서 돌릴지 표 — 줄 순서가 우선순위다. 새 일 종류는 줄을 더해 정한다(정하지 않으면 시험이 '답 없는 칸'으로 떨어진다) */
export const WHERE_TABLE: readonly WhereRow[] = [
  { id: "scheduled", when: { job: ["scheduled"] }, where: "server", why: "예약한 일 — 손님이 앱을 보고 있지 않을 때 돌아요" },
  { id: "long", when: { job: ["long"] }, where: "server", why: "오래 걸리거나 앱이 닫혀도 이어져야 하는 일 — 휴대폰 안은 앱이 떠 있어야 돌아요" },
  { id: "watch", when: { job: ["watch"] }, where: "server", why: "조건 감시 — 앱이 닫혀 있는 동안에도 봐야 해요" },
  { id: "web", when: { inApp: false }, where: "server", why: "앱 밖(웹 · 부품 없는 예전 앱) — 휴대폰 안 브라우저가 없어요" },
  { id: "door-closed", when: { door: false }, where: "server", why: "기기 문이 닫혀 있어요(스위치 · 운영자) — 예전 그대로 서버 브라우저" },
  { id: "site-no-device", when: { siteDevice: false }, where: "server", why: "그 사이트는 휴대폰 안 브라우저 길이 닫혀 있어요 — 서버 쪽 규칙(막혔으면 다른 길)으로" },
  { id: "server-blocked", when: { job: ["now"], serverBlocked: true }, where: "device", why: "서버 브라우저를 막은 사이트 — 손님 휴대폰 안 브라우저로" },
  { id: "needs-phone", when: { job: ["now"], phoneOnly: true }, where: "device", why: "휴대폰에만 있는 기능이 꼭 필요한 일 — 손님 휴대폰 안 브라우저로" },
  { id: "server-login", when: { job: ["now"], serverLogin: true }, where: "server", why: "서버에 저장된 로그인(연결 · 맡긴 본인확인)이 있는 일 — 손님 손 없이 서버에서" },
  { id: "card-first", when: { job: ["now"] }, where: "server", why: "로그인은 대화 안 카드 먼저 — 서버에서 시작하고 카드로 안 되는 로그인(QR · 앱 넘김)만 휴대폰 안으로" },
];

/** 휴대폰 안으로 보내는 줄 — 이 목록뿐(사장님 결정 2026-12-08 '서버 먼저'). 카드로 안 되는 로그인(QR · 앱 넘김)은 표가 아니라 서버 일이 만나면 phoneNext 로 넘긴다 */
export const DEVICE_ROWS = ["server-blocked", "needs-phone"] as const;

export type WhereAnswer = { where: WhereTo; why: string; /** 맞은 줄 이름(표에 없는 칸이면 unlisted) */ row: string };

/** 어디서 돌릴지 — 표의 첫 맞는 줄. 표에 없는 칸(새 값을 더하고 줄을 정하지 않음)이면 안전한 쪽(서버 = 예전 그대로) */
export function whereToRun(input: WhereInput): WhereAnswer {
  const row = WHERE_TABLE.find(({ when }) => (Object.keys(when) as Array<keyof WhereWhen>).every((key) => (key === "job" ? when.job!.includes(input.job) : when[key] === input[key])));
  return row ? { where: row.where, why: row.why, row: row.id } : { where: "server", why: "표에 없는 칸 — 예전 그대로 서버 브라우저", row: "unlisted" };
}

/**
 * 서버 브라우저에서 돌다가 휴대폰 안 브라우저가 이어받을 수 있는 일인가 — 앱 안 + 기기 문 + 손님이 지금 보는 일 + 그 사이트 휴대폰 칸 열림.
 * 서버에서 QR 찍기 로그인처럼 같은 휴대폰으로는 할 수 없는 손님 차례를 만나면 그 자리에서 휴대폰 안으로 옮겨 잇는다(작업 서버 phoneNext · runner.ts phoneLogin).
 * 표가 device 로 보내는 칸은 모두 이 조건 안이다(규칙 시험 scripts/app-login-to-phone.test.ts)
 */
export function phoneCanTakeOver(input: WhereInput): boolean {
  return input.inApp && input.door && input.job === "now" && input.siteDevice;
}

/** 입력 값 목록의 모든 조합 — 시험용(값을 더하면 조합이 저절로 늘어난다) */
export function allWhereInputs(): WhereInput[] {
  let out: Array<Partial<WhereInput>> = [{}];
  for (const key of Object.keys(WHERE_INPUTS) as Array<keyof WhereInput>) out = out.flatMap((partial) => (WHERE_INPUTS[key] as readonly unknown[]).map((value) => ({ ...partial, [key]: value })));
  return out as WhereInput[];
}

/**
 * 기기에서 돌다 앱이 닫히거나 통로가 끊기면 — 코드에서 확인한 지금 동작을 그대로 적는다(lib/agent/device/driver.ts · lib/agent/run/runner.ts · lib/talk/continue.ts). 바꾸지 않는다.
 *   기다림   보낸 걸음은 그 걸음의 기다림(20초 · 주소 열기 35초 — 처음 보낸 때부터 재고, 다시 붙어도 늘지 않는다) 안에 답이 없으면 실패, 보내기 전 걸음은 다시 붙기를 1분 기다린다.
 *            그 안에 다시 붙으면 이어서 한다(읽기는 다시 보내고 화면을 바꾸는 걸음은 다시 하지 않음 · 마지막 주소를 알려 페이지를 잃었으면 다시 연다)
 *   멈춤     안 붙으면 엔진이 failed 로 끝낸다(막힘 blocked 아님) — 까닭 한 줄 '앱이 닫혀서 멈췄어요.'(실패 종류 device_gone · 2026-12-08 전수조사 ⑪, 예전엔 '화면을 다루다가 문제가 생겨'로 뭉개짐), 아무것도 다시 시작하지 않는다
 *   서버로   이어 가지 않는다 — 기기 로그인 상태는 휴대폰에만 있어 서버로 옮길 수 없고(드라이버 exportSession 없음), 하다 만 화면을 서버가 새로 열면 같은 걸음을 두 번 할 수 있다
 *   손님 차례(로그인 · 인증 앱 승인 · 승인 카드)에는 걸음이 없어 끊겨도 멈추지 않는다 — 작업 서버의 기다림 상한(AGENT_HANDOFF_TIMEOUT_MINUTES)까지
 */
export const DEVICE_GONE = {
  sentWaitMs: DEVICE_LIMITS.stepMs,
  gotoWaitMs: DEVICE_LIMITS.gotoMs,
  unsentWaitMs: DEVICE_LIMITS.connectMs,
  then: "stop",
  /** 멈출 때의 까닭 한 줄 — 실패 종류 표(lib/agent/run/fail-kinds.ts) */
  fail: "device_gone",
  serverContinue: false,
} as const;
