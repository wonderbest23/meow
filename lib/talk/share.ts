/*
 * 대화 안 결과물을 휴대폰으로 — 파일은 공유 시트(navigator.share files), 안 되면 내려받기. 글은 공유 시트(text), 안 되면 복사.
 * 손님이 취소하면(AbortError) 아무 일도 없던 것으로 본다. 규칙 시험: scripts/talk-send.test.ts
 */
export type ShareNav = {
  canShare?(data: { files?: File[] }): boolean;
  share?(data: { files?: File[]; title?: string; text?: string }): Promise<void>;
  clipboard?: { writeText(text: string): Promise<void> };
};
export type ShareOutcome = "shared" | "downloaded" | "copied" | "cancelled" | "failed";

const cancelled = (error: unknown) => error instanceof Error && error.name === "AbortError";

export async function shareFile(file: File, nav: ShareNav, download: (file: File) => void): Promise<ShareOutcome> {
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: file.name }); return "shared"; }
    catch (error) { if (cancelled(error)) return "cancelled"; }
  }
  try { download(file); return "downloaded"; } catch { return "failed"; }
}

export async function shareText(text: string, nav: ShareNav, title?: string): Promise<ShareOutcome> {
  if (nav.share) {
    try { await nav.share({ text, ...(title ? { title } : {}) }); return "shared"; }
    catch (error) { if (cancelled(error)) return "cancelled"; }
  }
  try { await nav.clipboard?.writeText(text); return nav.clipboard ? "copied" : "failed"; } catch { return "failed"; }
}

/** 브라우저에서 파일 내려받기 — 임시 주소를 만들어 누르고 지운다 */
export function downloadFile(file: File) {
  const url = URL.createObjectURL(file), link = document.createElement("a");
  link.href = url; link.download = file.name; document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const SHARE_LINE: Record<ShareOutcome, string> = { shared: "", downloaded: "다운로드했어요", copied: "복사했어요", cancelled: "", failed: "지금은 보내지 못했어요. 다시 눌러 주세요." };
