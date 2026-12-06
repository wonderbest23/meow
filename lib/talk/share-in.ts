import { ATTACH_REFUSED, attachTypeOf, cleanAttachName, TALK_ATTACH } from "./attach";
import { TALK_LIMITS } from "./config";

/*
 * 다른 앱에서 공유 받기 — 사진 앱 · 브라우저 · 파일 앱의 '공유' → 앱 줄의 오늘창업 → 대화 입력칸(글 · 링크는 초안, 사진 · 파일은 첨부).
 * 보내지 않는다 — 입력칸에 넣고 커서만 둔다. 보내는 것은 손님.
 * 근거: 참고 앱 실측(2026-12-06) — 안드로이드 공유 시트의 앱 줄에 앱이 나오고(SEND · SEND_MULTIPLE, 모든 형식을 받음) 받은 것이 대화로 간다.
 *       그 뒤 화면 모양은 기록이 없다 → 새 화면을 지어내지 않고 우리 입력칸 · 기존 첨부 길(app/plan/talk/talk-attach.ts readPicked)을 그대로 쓴다.
 * 길
 *   기기  안드로이드 MainActivity → device/OneulShareIn.kt, 아이폰 공유 확장 OneulShare/ShareViewController.swift(앱 묶음 폴더) — 받은 것을 기기에 잠깐 둔다.
 *         사진은 기기에서 긴 변 1568px JPEG 로 줄여 둔다(원본 20MB 까지 읽음). 사진 아닌 파일은 5MB 까지만 읽는다. 21번째부터는 읽지 않고 수만 센다(more)
 *   웹    대화 화면(로그인 뒤에만 그려진다 — app/plan/talk/page.tsx)이 앱 부품(OneulDevice.takeShared)에서 꺼낸다. 꺼내면 기기에서 지워진다.
 *         이 파일의 planSharedIn 이 나눈다 → 글 · 링크는 입력칸 초안(뒤에 잇기), 사진 · 파일은 readPicked(종류 · 크기 · 모두 6MB · 20개 — lib/talk/attach.ts 한 곳)
 *   로그인 전  대화 화면이 없어 아무도 꺼내지 않는다 → 기기에 남아 있다가 로그인 뒤 대화 화면이 꺼낸다(한 시간 안). 한 시간이 지나면 버린다(기기도 지움)
 *   첨부 문  사진 · 파일은 대화의 첨부 줄이 열린 계정에서만 붙는다(ATTACH_READY && extras — 닫혀 있으면 한 줄로 알리고 붙이지 않는다). 글 · 링크는 언제나
 * 표(SHARE_IN_TABLE): 종류 × 크기 × 개수 × 상태 — 모든 칸에 답. 규칙 시험 scripts/share-in.test.ts 가 칸마다 실제 길(planSharedIn → readPicked)을 돌려 표와 맞춘다
 * 앱 쪽 숫자(Kotlin · Swift)는 이 SHARE_IN 을 따라 적고, 시험이 같은지 본다
 */
export const SHARE_IN = {
  /** 로그인 전에 받은 것을 기기에 두는 시간 */
  holdMs: 60 * 60 * 1000,
  /** 기기가 읽는 사진 원본 상한 — 기기에서 줄인 뒤 첨부 규칙(5MB)을 다시 본다 */
  imageRawBytes: 20 * 1024 * 1024,
  /** 사진 아닌 파일 — 첨부와 같은 5MB */
  fileBytes: TALK_ATTACH.fileBytes,
  /** 한 번에 받는 수 — 첨부와 같은 20개 */
  count: TALK_ATTACH.count,
  /** 기기가 읽어 두는 모두의 크기 — 첨부와 같은 6MB. 넘는 것부터는 읽지 않고 over 표시(웹이 '모두 6MB까지' 한 줄) */
  totalBytes: TALK_ATTACH.totalBytes,
  /** 기기에서 사진을 줄이는 긴 변 · JPEG 품질(웹 첨부와 같은 값) */
  imageEdge: TALK_ATTACH.imageEdge,
  jpegQuality: 85,
  /** 입력칸 글자 수 — 손님 말 상한과 같다 */
  textChars: TALK_LIMITS.message,
} as const;

/** 기기가 넘기는 받은 것 — data 는 base64(없으면 기기가 읽지 않음: 하나가 상한을 넘음 · 모두 6MB 를 넘음(over) · 읽기 실패) */
export type SharedFileIn = { name: string; mediaType: string; size: number; data?: string; over?: boolean };
export type SharedIn = { at: number; texts: string[]; files: SharedFileIn[]; more: number };

export const SHARE_IN_LINES = {
  closed: "사진 · 파일은 아직 대화에 붙일 수 없어요.",
  long: `글이 길어 앞 ${TALK_LIMITS.message}자까지만 넣었어요.`,
  imageSize: `사진 하나는 ${SHARE_IN.imageRawBytes / 1024 / 1024}MB까지 받을 수 있어요.`,
} as const;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const TEXT_PIECE = 20_000;

/** 앱 부품의 답을 모양대로 — 틀리면 null(아무것도 넣지 않는다) */
export function parseSharedIn(raw: unknown): SharedIn | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const at = typeof value.at === "number" && Number.isFinite(value.at) ? value.at : NaN;
  if (!Number.isFinite(at)) return null;
  const texts = (Array.isArray(value.texts) ? value.texts : []).filter((text): text is string => typeof text === "string").map((text) => text.slice(0, TEXT_PIECE)).slice(0, SHARE_IN.count);
  const files: SharedFileIn[] = [];
  for (const entry of Array.isArray(value.files) ? value.files.slice(0, SHARE_IN.count) : []) {
    const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const name = cleanAttachName(item.name);
    const size = typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0 ? item.size : -1;
    if (!name || size < 0) continue;
    const data = typeof item.data === "string" && item.data.length % 4 === 0 && BASE64.test(item.data) ? item.data : undefined;
    files.push({ name, mediaType: typeof item.mediaType === "string" ? item.mediaType : "", size, ...(data ? { data } : {}), ...(!data && item.over === true ? { over: true } : {}) });
  }
  const more = typeof value.more === "number" && Number.isFinite(value.more) && value.more > 0 ? Math.floor(value.more) : 0;
  if (!texts.some((text) => text.trim()) && !files.length && !more) return null;
  return { at, texts, files, more };
}

/** 받은 글 조각들 — 앞뒤 빈칸을 걷고, 같은 줄 · 앞 조각에 이미 든 조각(제목 + 주소에서 주소만 따로 온 것 등)은 한 번만 */
export function sharedText(texts: readonly string[]): string {
  const pieces: string[] = [];
  for (const raw of texts) {
    const text = raw.replace(/\r\n?/g, "\n").trim();
    if (!text || pieces.some((piece) => piece.includes(text))) continue;
    pieces.push(text);
  }
  return pieces.join("\n");
}

const bytesOf = (data: string) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0));

export type SharePlan = {
  /** 입력칸에 둘 글(지금 글 뒤에 이음) — 받은 글이 없으면 null(입력칸 그대로) */
  draft: string | null;
  /** 첨부 길(readPicked)로 보낼 파일 */
  files: File[];
  /** 입력창 위 띠에 보일 까닭 줄(받지 못한 것 · 자른 것) — 없으면 빈 목록 */
  lines: string[];
  /** 한 시간이 지나 버림 */
  dropped: boolean;
};

/**
 * 받은 것을 나눈다 — 글 · 링크는 입력칸, 사진 · 파일은 첨부 길로. 첨부의 크기 · 모두 6MB · 개수는 readPicked 가 다시 본다(한 곳)
 * now 와 받은 시각이 한 시간 넘게 떨어졌으면 버린다(기기 시계가 앞서 있어 받은 시각이 1분 넘게 미래여도 버린다)
 */
export function planSharedIn(got: SharedIn, context: { now: number; attachOpen: boolean; draft: string; tray: number }): SharePlan {
  if (context.now - got.at > SHARE_IN.holdMs || got.at - context.now > 60_000) return { draft: null, files: [], lines: [], dropped: true };
  const lines: string[] = [];
  const say = (line: string) => { if (!lines.includes(line)) lines.push(line); };
  let draft: string | null = null;
  const text = sharedText(got.texts);
  if (text) {
    const now = context.draft.replace(/\s+$/, "");
    const joined = now && !now.includes(text) ? `${now}\n${text}` : now || text;
    if (joined.length > SHARE_IN.textChars) say(SHARE_IN_LINES.long);
    draft = joined.slice(0, SHARE_IN.textChars);
  }
  const files: File[] = [];
  if (got.files.length || got.more) {
    if (!context.attachOpen) say(SHARE_IN_LINES.closed);
    else {
      let room = Math.max(0, SHARE_IN.count - context.tray);
      for (const item of got.files) {
        const type = attachTypeOf(item.name, item.mediaType);
        if (!type) { say(ATTACH_REFUSED.type); continue; }
        if (!item.data) {
          say(item.over ? ATTACH_REFUSED.total : type.kind === "image" ? (item.size > SHARE_IN.imageRawBytes ? SHARE_IN_LINES.imageSize : ATTACH_REFUSED.shape) : (item.size > SHARE_IN.fileBytes ? ATTACH_REFUSED.size : ATTACH_REFUSED.shape));
          continue;
        }
        if (room <= 0) { say(ATTACH_REFUSED.count); continue; }
        room -= 1;
        files.push(new File([bytesOf(item.data)], item.name, { type: type.mediaType }));
      }
      if (got.more) say(ATTACH_REFUSED.count);
    }
  }
  return { draft, files, lines, dropped: false };
}

/*
 * 표 — 종류 × 크기 × 개수 × 상태. 위에서부터 처음 맞는 줄이 답이다(적히지 않은 칸은 무엇이든).
 *   종류  text 글 · link 링크(브라우저 공유 = 제목 + 주소) · image 사진 · file pdf · txt · md · csv · docx · other 그 밖(동영상 · 압축 파일 등)
 *   크기  fits 들어감 · over-one 하나가 상한을 넘음(글 2000자 · 사진 원본 20MB · 파일 5MB) · over-total 합이 넘음(입력칸 글 + 받은 글 2000자 · 첨부 모두 6MB)
 *   개수  one · many(2~20) · over(21개 넘게 — 글 조각은 개수 상한이 없고 글자 수로만 자른다)
 *   상태  attach-open 로그인 + 첨부 줄 열림 · attach-closed 로그인 + 첨부 줄 닫힘(지금 운영 — ATTACH_READY 가 실측 대기라 모두 여기) · signed-out 로그인 전(한 시간 안) · expired 한 시간 지남
 * 답
 *   draft 입력칸 초안 · draft-cut 앞 2000자만 + 까닭 줄 · tray 모두 첨부 · tray-some 일부 첨부 + 까닭 줄 · refuse 아무것도 붙이지 않음 + 까닭 줄
 *   hold 로그인 전 — 보이는 것 없이 기기에 둠(로그인 뒤 대화 화면에서 같은 칸의 로그인 답) · drop 버림(보이는 것 없음)
 */
export const SHARE_IN_AXES = {
  kind: ["text", "link", "image", "file", "other"],
  size: ["fits", "over-one", "over-total"],
  count: ["one", "many", "over"],
  state: ["attach-open", "attach-closed", "signed-out", "expired"],
} as const;
export type ShareCell = { [K in keyof typeof SHARE_IN_AXES]: (typeof SHARE_IN_AXES)[K][number] };
export type ShareTake = "draft" | "draft-cut" | "tray" | "tray-some" | "refuse" | "hold" | "drop";
type ShareWhen = { [K in keyof ShareCell]?: readonly ShareCell[K][] };
export type ShareRow = { id: string; when: ShareWhen; take: ShareTake; /** 띠에 보일 까닭 줄(없으면 null) */ line: string | null };

export const SHARE_IN_TABLE: readonly ShareRow[] = [
  { id: "expired", when: { state: ["expired"] }, take: "drop", line: null },
  { id: "signed-out", when: { state: ["signed-out"] }, take: "hold", line: null },
  { id: "text-fits", when: { kind: ["text", "link"], size: ["fits"] }, take: "draft", line: null },
  { id: "text-long", when: { kind: ["text", "link"] }, take: "draft-cut", line: SHARE_IN_LINES.long },
  { id: "attach-closed", when: { state: ["attach-closed"] }, take: "refuse", line: SHARE_IN_LINES.closed },
  { id: "other", when: { kind: ["other"] }, take: "refuse", line: ATTACH_REFUSED.type },
  { id: "fits-over-count", when: { size: ["fits"], count: ["over"] }, take: "tray-some", line: ATTACH_REFUSED.count },
  { id: "fits", when: { size: ["fits"] }, take: "tray", line: null },
  { id: "image-over-one-alone", when: { kind: ["image"], size: ["over-one"], count: ["one"] }, take: "refuse", line: SHARE_IN_LINES.imageSize },
  { id: "image-over-one", when: { kind: ["image"], size: ["over-one"] }, take: "tray-some", line: SHARE_IN_LINES.imageSize },
  { id: "file-over-one-alone", when: { kind: ["file"], size: ["over-one"], count: ["one"] }, take: "refuse", line: ATTACH_REFUSED.size },
  { id: "file-over-one", when: { kind: ["file"], size: ["over-one"] }, take: "tray-some", line: ATTACH_REFUSED.size },
  { id: "over-total-alone", when: { size: ["over-total"], count: ["one"] }, take: "refuse", line: ATTACH_REFUSED.total },
  { id: "over-total", when: { size: ["over-total"] }, take: "tray-some", line: ATTACH_REFUSED.total },
];

/** 표의 답 — 처음 맞는 줄. 맞는 줄이 없으면 null(시험이 '답 없는 칸'으로 떨어뜨린다) */
export function shareInRow(cell: ShareCell): ShareRow | null {
  return SHARE_IN_TABLE.find(({ when }) => (Object.keys(when) as Array<keyof ShareCell>).every((key) => (when[key] as readonly string[]).includes(cell[key]))) ?? null;
}

/** 모든 칸 — 축의 값을 더하면 칸이 저절로 늘어난다 */
export function allShareCells(): ShareCell[] {
  let out: Array<Partial<ShareCell>> = [{}];
  for (const key of Object.keys(SHARE_IN_AXES) as Array<keyof ShareCell>) out = out.flatMap((partial) => (SHARE_IN_AXES[key] as readonly string[]).map((value) => ({ ...partial, [key]: value })));
  return out as ShareCell[];
}
