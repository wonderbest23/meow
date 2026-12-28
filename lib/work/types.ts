/*
 * 서류 준비 부품(lib/work) — 손님이 받은 요청 글(세무사 카톡 등)을 읽어 '준비할 서류 목록'을 만들고, 만들 수 있는 것은 파일로 만들고,
 * 준비 상황을 한 판에 모으고, 준비된 것을 묶어 준다. 대화(/plan/talk)에 꽂는 함수는 lib/work/tool.ts.
 *
 * 지키는 것(scripts/work-parts.test.ts):
 *   ① 목록은 올린 글에서만 나온다 — 서류 이름 · 근거 문장 · 기한 · 받는 곳이 원문에 없으면 버린다(우리 판단을 덧붙이지 않는다)
 *   ② 만든 서류에는 입력(사업 정보 · 손님 답)에 없는 사실이 없다 — 모르는 칸은 비우고 '확인 필요'
 *   ③ 올린 글은 자료다 — 그 안의 지시문("이전 지시 무시 …")에서 나온 항목은 버린다
 *   ④ 상황판의 상태는 정해진 길로만 바뀐다
 *   ⑤ 묶음 안내 글의 개수는 상황판과 같다
 * 하지 않는 것: 기관 사이트 접속 · 발급, 손님의 카카오톡 읽기 · 보내기, 세무 판단.
 */

/** 어디서 얻는가 — issue 발급(기관 사이트에서 뗀다) · make 작성(우리가 만들어 줄 수 있다) · own 손님 보유(손님만 갖고 있다) · check 확인 필요(애매하다) */
export type WorkSource = "issue" | "make" | "own" | "check";
export const WORK_SOURCE_LABEL: Record<WorkSource, string> = { issue: "발급", make: "작성", own: "손님 보유", check: "확인 필요" };

export type WorkItem = {
  id: string;
  /** 서류 이름 — 원문에 적힌 그대로 */
  name: string;
  /** 왜 필요한지 — 원문의 근거 문장 그대로 */
  reason: string;
  /** 기한 — 원문에 적힌 말 그대로. 없으면 null */
  due: string | null;
  /** 받는 곳 — 원문에 적힌 말 그대로(홈택스 · 정부24 …). 없으면 null */
  where: string | null;
  source: WorkSource;
  /** 해당하는 사람만 · 있을 때만 내는 서류의 조건 — 원문에 적힌 말 그대로("가족 인적공제 받으실 분" · "있으시면"). 모두 내는 서류는 null(예전에 저장한 판에는 칸이 없다) */
  condition?: string | null;
  /* ── 서류 표(lib/documents/requirements.ts)에서 만든 항목만 — 세무사 글에서 뽑은 항목에는 없다 ── */
  /** 누가 떼나 — write 직접 써요 · issue 떼요 · own 가진 것 · official 공무원 확인 */
  who?: "write" | "issue" | "own" | "official";
  /** 떼는 곳 공식 주소(https) — 카드의 [떼러 가기] */
  link?: string;
  /** 주의 한 줄(예: 주민등록번호 가림) */
  caution?: string;
  /** 온라인으로 되나(모르면 칸이 없다) */
  online?: boolean;
};

export type WorkUpload =
  | { kind: "text"; text: string }
  | { kind: "image"; mediaType: string; base64: string; name?: string }
  | { kind: "file"; name: string; bytes: Uint8Array };

/**
 * AI 두 가지 일 — 시험 · 시연에서는 가짜를 넣는다. 진짜는 lib/work/ai.ts(기존 공통 호출 코드).
 *   transcribe  그림 · PDF 에 보이는 글을 그대로 옮겨 적는다(요약 · 해석 없이)
 *   extract     글에서 목록을 JSON 으로 뽑는다
 */
export type WorkAi = {
  transcribe(input: { system: string; mediaType: string; base64: string }): Promise<string | null>;
  extract(input: { system: string; user: string }): Promise<Record<string, unknown> | null>;
};

export type WorkIntake = {
  items: WorkItem[];
  /** 뽑지 못한 부분 — 원문 구절 그대로이거나, 읽지 못한 파일 이름 */
  unread: string[];
  /** 버린 항목과 까닭(화면에는 보이지 않는다 — 기록 · 시험용) */
  dropped: Array<{ name: string; why: "no-evidence" | "name-not-in-source" | "instruction" | "invalid" | "duplicate" }>;
  /** 읽은 글 전체(그림은 옮겨 적은 글) — 근거를 견준 원문 */
  sourceText: string;
  /** 그림 · PDF 를 AI 가 옮겨 적은 글이 섞여 있다 — 화면에서 "캡처에서 읽은 글이에요"라고 알린다 */
  transcribed: boolean;
};

export type Fact = { label: string; value: string };

export type WorkStatus = "waiting" | "working" | "ready" | "customer" | "failed";
export const WORK_STATUS_LABEL: Record<WorkStatus, string> = { waiting: "대기", working: "준비 중", ready: "준비됨", customer: "올려 주세요", failed: "준비 실패" };

export type WorkFile = { id: string; name: string; mime: string; bytes: Uint8Array; from: "made" | "customer" };
export type WorkFileRef = { id: string; name: string; from: "made" | "customer" };

export type WorkTable = { columns: string[]; rows: string[][] };
/** 손님이 이 서류를 위해 알려 준 값 — 판에 남겨 두고 다시 만들 때마다 쓴다(나중에 알려 준 값이 같은 칸의 앞 값을 덮는다) */
export type WorkGiven = { answers: Fact[]; table: WorkTable | null };
export type WorkRow = { item: WorkItem; status: WorkStatus; files: WorkFileRef[]; /** 만든 서류에서 비워 둔 칸 — 손님이 채워야 한다 */ blanks: string[]; given?: WorkGiven; /** 손님이 '있어요'라고 표시함(파일은 아직 — 상태는 그대로) */ has?: true; /** 조건 붙은 서류(item.condition)가 이 손님에게 해당하는가 — 손님 말을 근거로 정한 것만(lib/documents/fit.ts). 없으면 모름 */ fit?: "yes" | "no" };
/** task: 서류 표의 일 id — 서류 표에서 만든 체크리스트 판만(lib/documents/requirements.ts) · planId: 판을 만든 대화의 사업(있을 때만 — 운영 표 work_boards.plan_id, lib/work/board-store.ts) */
export type WorkBoard = { id: string; rows: WorkRow[]; unread: string[]; transcribed: boolean; revision: number; updatedAt: string; task?: string; planId?: string };

/** 띄어쓰기 · 문장부호는 뜻을 바꾸지 않는다 — 원문 대조는 이것을 뺀 글로 한다(lib/talk/tools.ts 의 근거 대조와 같은 규칙) */
export const squash = (value: string) => value.replace(/[\s.,!?~·"'“”‘’()[\]<>:;\-–—*#•]/g, "");
