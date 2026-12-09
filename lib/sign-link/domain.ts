import { DECLINE_REASONS, SIGN_LIMITS, type DeclineReason } from "./config";

/*
 * 자체 서명 링크 — 모양과 규칙(저장 · 화면 · 서버가 모두 여기서 읽는다). Web Crypto 만 쓴다(Workers · Node 그대로).
 *   토큰    서버가 만든 32바이트(256비트) 난수 → base64url 43자. DB 에는 SHA-256 해시(hex)만 둔다 — 원래 토큰은 요청한 손님의 대화 카드에만
 *   상태    waiting(기다림) → signed(서명함) · declined(거절) · canceled(요청한 손님이 취소). 서명 · 거절 · 취소는 waiting 에서만, 한 번만
 *   기한    expiresAt 이 지나면 waiting 이어도 공개 화면에는 없는 링크(404)와 같다
 *   그림    서명 그림은 획(정수 좌표 점 목록)으로 받는다 — 그림 파일을 받지 않는다(크기 · 모양을 코드가 센다). 확인서에는 같은 획을 선으로 그린다
 * 규칙 시험: scripts/sign-link.test.ts
 */
export type SignState = "waiting" | "signed" | "declined" | "canceled";
/** 한 획 = [x0, y0, x1, y1, …] (가로 0~1000 · 세로 0~400 정수) */
export type Stroke = number[];
export type SignMark = { name: string; strokes: Stroke[]; at: string; ip: string; agent: string };
export type SignRequest = {
  /** 요청 번호(확인서에 싣는다) — 토큰과 무관한 다른 난수 */
  id: string;
  tokenHash: string;
  owner: string;
  /** 대화 카드 번호 — 같은 카드로 링크를 두 번 만들지 않는다 */
  ticketId: string;
  artifactId: string;
  version: number;
  title: string;
  /** 문서를 그린 날(한국 날짜) — 같은 날짜로 다시 그리면 같은 바이트가 나온다 */
  docDate: string;
  /** 요청 때 그린 PDF 의 SHA-256(hex) */
  docHash: string;
  docBytes: number;
  pages: number;
  signerName: string;
  /** 받은 사람 화면의 '보낸 사람' — 손님이 먼저 넣은 서명의 이름 또는 대화에서 말한 이름, 없으면 빈 글(화면이 기본 말로) */
  senderName: string;
  /** 요청한 손님이 먼저 넣은 서명(선택) */
  ownerMark: SignMark | null;
  state: SignState;
  createdAt: string;
  expiresAt: string;
  openedAt: string | null;
  signerMark: SignMark | null;
  declinedAt: string | null;
  declineReason: DeclineReason | null;
  canceledAt: string | null;
  /** 서명본(원본 + 확인서 쪽)의 SHA-256 · 크기 · 모음함 항목 번호 */
  signedHash: string | null;
  signedBytes: number | null;
  signedArtifactId: string | null;
};
export type SignEventKind = "created" | "owner_signed" | "relinked" | "opened" | "signed" | "declined" | "canceled" | "saved";
export type SignEvent = { requestId: string; kind: SignEventKind; at: string; ip: string; agent: string };

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** 32바이트 난수 토큰(43자) */
export function newSignToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
/** 요청 번호 — 'SL-' + 12자리 대문자 영숫자(토큰과 다른 난수) */
export function newRequestId(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `SL-${[...crypto.getRandomValues(new Uint8Array(12))].map((byte) => alphabet[byte % alphabet.length]).join("")}`;
}
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
export const REQUEST_ID_SHAPE = /^SL-[A-Z0-9]{12}$/;
export const isSignToken = (value: unknown): value is string => typeof value === "string" && TOKEN_SHAPE.test(value);

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}
/** 토큰 해시 — 용도 이름을 붙여 다른 해시와 섞이지 않게 */
export const tokenHash = (token: string) => sha256Hex(`sign-link:v1:${token}`);

/** 이름 견주기 — 앞뒤 · 가운데 빈칸과 대소문자를 무시하고 같은 글자여야 한다 */
export const squashName = (value: string) => value.normalize("NFC").replace(/\s+/g, "").toLowerCase();
export function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!name || name.length > SIGN_LIMITS.name || /[<>/\\"*|?:₩{}[\]]/.test(name)) return null;
  return name;
}
export const sameName = (typed: unknown, expected: string) => typeof typed === "string" && squashName(typed).length > 0 && squashName(typed) === squashName(expected);

/** 서명 그림 검사 — 획 1~40개, 점 합 1500개까지, 좌표는 칸 안 정수, 획마다 점 2개 이상. 너무 작은 낙서(점 하나 · 길이 거의 0)는 받지 않는다 */
export function cleanStrokes(raw: unknown): Stroke[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > SIGN_LIMITS.strokes) return null;
  let points = 0, travel = 0;
  const out: Stroke[] = [];
  for (const stroke of raw) {
    if (!Array.isArray(stroke) || stroke.length < 4 || stroke.length % 2) return null;
    points += stroke.length / 2;
    if (points > SIGN_LIMITS.points) return null;
    const clean: number[] = [];
    for (let index = 0; index < stroke.length; index += 2) {
      const x = stroke[index], y = stroke[index + 1];
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > SIGN_LIMITS.width || y > SIGN_LIMITS.height) return null;
      if (index) travel += Math.hypot(x - clean[clean.length - 2], y - clean[clean.length - 1]);
      clean.push(x, y);
    }
    out.push(clean);
  }
  return travel >= 40 ? out : null;
}
export const cleanReason = (value: unknown): DeclineReason | null => (DECLINE_REASONS as readonly string[]).includes(String(value)) ? value as DeclineReason : null;
/** 기기 정보 — 글자만 · 길이 상한 */
export const cleanAgent = (value: string | null | undefined) => (value ?? "").replace(/[^\x20-\x7e]/g, "").slice(0, SIGN_LIMITS.agent);
export const cleanIp = (value: string | null | undefined) => {
  const ip = (value ?? "").split(",")[0].trim();
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : "";
};

/** 공개 화면에서 열 수 있는가 — 기다림이고 기한 전. 그 밖(지남 · 취소)은 틀린 링크와 같은 404. 서명함 · 거절은 결과 화면 */
export type PublicLook = "open" | "signed" | "declined" | "gone";
export function publicLook(row: SignRequest | null, now: number): PublicLook {
  if (!row || row.state === "canceled") return "gone";
  if (row.state === "signed") return "signed";
  if (row.state === "declined") return "declined";
  return Date.parse(row.expiresAt) > now ? "open" : "gone";
}

/** 한국 시각 'YYYY-MM-DD HH:mm:ss (KST)' */
export function koreaTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const at = new Date(Date.parse(iso) + 9 * 3600_000);
  if (Number.isNaN(at.getTime())) return "-";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())} (KST)`;
}
/** 한국 날짜 'YYYY-MM-DD' */
export const koreaDate = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

/** 서명 그림을 SVG 선 하나로(화면 미리보기) — 좌표는 정수뿐이라 글자를 섞지 않는다 */
export function strokesPath(strokes: readonly Stroke[]): string {
  return strokes.map((stroke) => stroke.reduce((path, value, index) => path + (index % 2 ? `,${value}` : `${index ? " L" : "M"}${value}`), "")).join(" ");
}
