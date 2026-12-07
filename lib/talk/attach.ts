import type { TurnBlock } from "../llm/tool-turn";
import type { WorkUpload } from "../work/types";

/*
 * 자율 채팅의 사진 · 파일 첨부 — 손님 말 하나에 붙어 /api/talk 로 간다(따로 올리는 저장소 없이 그 차례의 AI 에게만).
 * 근거: 참고 앱 앱 코드 사실 — 첨부 메뉴 줄(사진/동영상 · 카메라 · 파일), 한 번에 20개까지(명세 01 §2-5 · 05 §6), 첨부 대기열(items · ready_to_send · limit_notice · queue_limit).
 *   종류      사진: jpeg · png · webp · gif(AI 가 읽는 그림 형식) · 파일: pdf · txt · md · csv · docx(서류 부품 lib/work/intake.ts 가 읽는 형식과 같다)
 *   동영상    구현(다른 길) — 참고 앱은 동영상 파일을 그대로 올린다(앱 코드 video_attachment_policy: max_bytes · max_long_edge · max_fps). 우리 AI 는 동영상을 읽지 못하므로
 *             기기에서 장면 몇 장(TALK_VIDEO.frames)을 시간 순서로 뽑아 사진으로 보내고, AI 에게는 '이 동영상에서 뽑은 장면'이라는 줄을 앞에 붙인다(같은 결과: AI 가 영상 내용을 본다).
 *             장면 이름 모양: "<파일 이름> · 장면 n (N장 중) · m:ss"(이름의 / 는 지워지므로 쓰지 않는다). 너무 긴 영상 · 못 여는 영상은 앱 문구 그대로 거절(TALK_VIDEO_REFUSED)
 *   크기      파일 하나 5MB(기존 저장 규칙 — lib/work/intake.ts WORK_ATTACHMENT_LIMIT 와 같은 값) · 한 말에 모두 6MB · 사진은 기기에서 긴 변 1568px JPEG 로 줄여 보낸다(app/plan/talk/talk-attach.ts)
 *   저장      첨부 자체는 어디에도 남기지 않는다 — 그 차례 AI 에게 한 번 가고 끝. 대화 기록(이 기기 · 서버)에는 이름 · 종류 · 크기만(files)
 *   AI        사진 → 그림 블록, pdf → 문서 블록, 글 파일 → 글 블록(이름 줄 + 내용), docx → 기존 Word 읽기로 글을 뽑아 글 블록. 손님 말 · 사업 상태 블록 앞에 놓는다(캐시 꼬리는 글 블록 그대로)
 *   서류      서류 준비(prepare_documents)도 같은 첨부를 읽는다(캡처 · 파일 → 할 일 목록 — 명세 00b)
 * 규칙 시험: scripts/talk-extras.test.ts
 */
export const TALK_ATTACH = {
  count: 20,
  fileBytes: 5 * 1024 * 1024,
  totalBytes: 6 * 1024 * 1024,
  imageEdge: 1568,
  name: 120,
} as const;
/** 동영상 → 장면 사진. frames 대입: 첨부 20개 한도 안에서 사진 · 파일과 함께 보내도록 6장 · edge 대입: 사진 긴 변 1568(위 값) · maxSeconds 대입: 앱 문구 '이 동영상은 너무 길어서 보낼 수 없어요'의 기준이 서버 값이라 10분 */
export const TALK_VIDEO = { frames: 6, maxSeconds: 600, edge: 1568 } as const;
/** 이름 없는 동영상의 이름(기록 · AI 앞 줄 · 말풍선이 같은 말을 쓴다) */
export const TALK_VIDEO_NAME = "동영상";
export const TALK_VIDEO_REFUSED = { long: "이 동영상은 너무 길어서 보낼 수 없어요", unreadable: "동영상을 불러오지 못했어요" } as const;
export const TALK_VIDEO_ACCEPT = "video/mp4,video/quicktime,video/webm";
const FRAME_NAME = / · 장면 (\d+) \((\d+)장 중\) · (\d+:\d\d)$/;
/** 장면 사진 이름 → 동영상 이름 · 번호 */
export function frameOf(name: string): { video: string; index: number; total: number; at: string } | null {
  const hit = name.match(FRAME_NAME);
  return hit ? { video: name.slice(0, hit.index), index: Number(hit[1]), total: Number(hit[2]), at: hit[3] } : null;
}
export const frameName = (video: string, index: number, total: number, seconds: number) => `${cleanAttachName(video).slice(0, 80)} · 장면 ${index} (${total}장 중) · ${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
export const TALK_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const TALK_FILE_TYPES: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
/** 파일 고르기 창에 줄 형식 — 사진 줄 · 파일 줄 */
export const TALK_IMAGE_ACCEPT = TALK_IMAGE_TYPES.join(",");
export const TALK_FILE_ACCEPT = [...Object.keys(TALK_FILE_TYPES), ...Object.values(TALK_FILE_TYPES).map((ext) => `.${ext}`)].join(",");
/** /api/talk 가 받는 몸통 크기 — 첨부 6MB 를 base64(4/3)로 실은 것 + 말 · 지난 대화 */
export const TALK_BODY_BYTES = Math.ceil(TALK_ATTACH.totalBytes * 4 / 3) + 200_000;

export type TalkAttachment = { kind: "image" | "file"; name: string; mediaType: string; data: string };
/** 대화 기록에 남는 것 — 이름 · 종류 · 크기만 */
export type TalkFileMeta = { kind: "image" | "file" | "video"; name: string; size: number; /** 동영상 길이(초) */ seconds?: number };

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const bytesOf = (data: string) => Math.floor(data.length * 3 / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
export const cleanAttachName = (raw: unknown) => (typeof raw === "string" ? raw.replace(/[\u0000-\u001f\\/]+/g, " ").replace(/\s+/g, " ").trim().slice(0, TALK_ATTACH.name) : "");
/** 파일 이름 끝으로 형식 찾기 — 기기가 형식을 비워 보낼 때(.md · .csv 는 자주 비어 온다) */
export function attachTypeOf(name: string, mediaType: string): { kind: "image" | "file"; mediaType: string } | null {
  const type = mediaType.toLowerCase().split(";")[0].trim();
  if ((TALK_IMAGE_TYPES as readonly string[]).includes(type)) return { kind: "image", mediaType: type };
  if (TALK_FILE_TYPES[type]) return { kind: "file", mediaType: type };
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const byExt = Object.entries(TALK_FILE_TYPES).find(([, value]) => value === ext);
  if (byExt) return { kind: "file", mediaType: byExt[0] };
  if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return { kind: "image", mediaType: `image/${ext === "jpg" ? "jpeg" : ext}` };
  return null;
}

export type AttachRefusal = "count" | "type" | "size" | "total" | "shape";
export const ATTACH_REFUSED: Record<AttachRefusal, string> = {
  count: `한 번에 ${TALK_ATTACH.count}개까지 보낼 수 있어요.`,
  type: "사진(jpg · png · webp · gif)과 pdf · txt · md · csv · docx 파일만 보낼 수 있어요.",
  size: "파일 하나는 5MB까지 보낼 수 있어요.",
  total: "한 번에 보내는 첨부는 모두 6MB까지예요. 몇 개를 빼고 보내 주세요.",
  shape: "첨부를 읽지 못했어요. 다시 골라 주세요.",
};

/** 서버가 받은 첨부 — 모양 · 형식 · 크기 · 개수를 모두 본다. 하나라도 틀리면 통째로 거절한다(일부만 AI 에게 가지 않게) */
export function parseTalkAttachments(raw: unknown): { ok: true; items: TalkAttachment[] } | { ok: false; why: AttachRefusal } {
  if (raw === undefined || raw === null) return { ok: true, items: [] };
  if (!Array.isArray(raw)) return { ok: false, why: "shape" };
  if (raw.length > TALK_ATTACH.count) return { ok: false, why: "count" };
  const items: TalkAttachment[] = [];
  let total = 0;
  for (const entry of raw) {
    const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const name = cleanAttachName(item.name), data = typeof item.data === "string" ? item.data : "";
    if (!name || !data || data.length % 4 !== 0 || !BASE64.test(data)) return { ok: false, why: "shape" };
    const type = attachTypeOf(name, typeof item.mediaType === "string" ? item.mediaType : "");
    if (!type || (item.kind !== undefined && item.kind !== type.kind)) return { ok: false, why: "type" };
    const size = bytesOf(data);
    if (size > TALK_ATTACH.fileBytes) return { ok: false, why: "size" };
    total += size;
    if (total > TALK_ATTACH.totalBytes) return { ok: false, why: "total" };
    items.push({ kind: type.kind, name, mediaType: type.mediaType, data });
  }
  return { ok: true, items };
}

export const fileMetaOf = (items: readonly TalkAttachment[]): TalkFileMeta[] => items.map((item) => ({ kind: item.kind, name: item.name, size: bytesOf(item.data) }));

/** 지난 대화로 AI 에게 다시 갈 때의 한 줄 — 첨부 자체는 그 차례에만 가고, 뒤에는 무엇을 보냈는지만 남는다 */
export function filesLine(files: readonly TalkFileMeta[] | undefined): string {
  if (!files?.length) return "";
  const images = files.filter((file) => file.kind === "image").length, videos = files.filter((file) => file.kind === "video").length, names = files.filter((file) => file.kind === "file").map((file) => file.name);
  return `(첨부: ${[images ? `사진 ${images}장` : "", videos ? `동영상 ${videos}개` : "", ...names].filter(Boolean).join(", ")})`;
}

const fromBase64 = (data: string) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
const TEXT_LIMIT = 20_000;

/** 그 차례 AI 에게 줄 블록 — 손님 말 앞에 놓인다. 읽지 못한 파일은 그 사실을 한 줄로 남긴다(지어내지 않게) */
export async function attachmentBlocks(items: readonly TalkAttachment[]): Promise<TurnBlock[]> {
  const blocks: TurnBlock[] = [];
  for (const item of items) {
    if (item.kind === "image") {
      // 동영상에서 뽑은 장면 — 그 동영상의 첫 장면 앞에 한 줄(무엇인지 · 몇 장 · 소리 없음)
      const frame = frameOf(item.name);
      if (frame?.index === 1) blocks.push({ type: "text", text: `[첨부 동영상: ${frame.video}] 아래 사진 ${frame.total}장은 이 동영상에서 시간 순서로 뽑은 장면이에요(각 장면 시각은 이름에, 소리는 없어요).` });
      blocks.push({ type: "image", source: { type: "base64", media_type: item.mediaType, data: item.data } });
      continue;
    }
    if (item.mediaType === "application/pdf") { blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: item.data }, title: item.name }); continue; }
    let text = "";
    try {
      if (TALK_FILE_TYPES[item.mediaType] === "docx") { const { extractCoachAttachment } = await import("../plan-builder/coach-attachment"); text = await extractCoachAttachment(fromBase64(item.data)); }
      else text = new TextDecoder("utf-8").decode(fromBase64(item.data));
    } catch { text = ""; }
    text = text.trim();
    blocks.push({ type: "text", text: text ? `[첨부 파일: ${item.name}]\n${text.slice(0, TEXT_LIMIT)}${text.length > TEXT_LIMIT ? "\n(뒷부분은 길어서 빠졌어요)" : ""}` : `[첨부 파일: ${item.name}] (이 파일의 글을 읽지 못했어요)` });
  }
  return blocks;
}

/** 서류 준비 부품에 넘길 것 — 사진은 그림, 파일은 바이트 그대로(읽는 것은 lib/work/intake.ts) */
export const attachmentUploads = (items: readonly TalkAttachment[]): WorkUpload[] => items.map((item) => item.kind === "image"
  ? { kind: "image", mediaType: item.mediaType, base64: item.data, name: item.name }
  : { kind: "file", name: /\.[a-z0-9]{2,5}$/i.test(item.name) ? item.name : `${item.name}.${TALK_FILE_TYPES[item.mediaType] ?? "txt"}`, bytes: fromBase64(item.data) });
