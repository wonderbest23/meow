/*
 * 복사 · 공유 — 브라우저 쪽(참고 앱 copy_text(text, sensitive) · share_text(text) · share_screenshot(app, message)).
 *   민감한 글(인증번호 · 카드 · 계좌 · 주민번호 모양)을 복사하면 60초 뒤 클립보드를 비운다 — 안드로이드 EXTRA_IS_SENSITIVE 대신(웹엔 그 표시가 없다)
 *   공유는 휴대폰 공유창(navigator.share) — 없으면 복사로. 그림 공유는 /api/app-prefs/share-card 의 PNG 를 파일로 넘긴다
 * 아무것도 서버로 보내지 않는다(그림 카드 만들기만 — 그 길은 글을 저장하지 않는다).
 */
import { safeNextPath } from "../http/safe-next";
export const SENSITIVE_CLEAR_MS = 60_000;
const SENSITIVE = [/\b\d{6}\b/, /\b(?:\d[ -]?){13,19}\b/, /\b\d{6}-?[1-4]\d{6}\b/, /\b\d{2,6}-\d{2,6}-\d{2,8}\b/, /비밀번호|인증번호|OTP|복구 ?코드/i];
export const looksSensitive = (text: string) => SENSITIVE.some((pattern) => pattern.test(text));

export async function copyText(text: string, sensitive = looksSensitive(text)): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); } catch { return false; }
  if (sensitive) window.setTimeout(() => { void navigator.clipboard.readText?.().then((now) => { if (now === text) void navigator.clipboard.writeText(""); }).catch(() => { void navigator.clipboard.writeText("").catch(() => {}); }); }, SENSITIVE_CLEAR_MS);
  return true;
}
export async function shareText(text: string): Promise<"shared" | "copied" | "failed"> {
  if (typeof navigator.share === "function") { try { await navigator.share({ text }); return "shared"; } catch { /* 닫았거나 막힘 — 복사로 */ } }
  return (await copyText(text, false)) ? "copied" : "failed";
}
export async function shareCard(cardUrl: string, text: string): Promise<"shared" | "copied" | "failed"> {
  try {
    const blob = await (await fetch(cardUrl)).blob();
    const file = new File([blob], "oneulstart.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return "shared"; }
  } catch { /* 그림 공유가 안 되면 글로 */ }
  return shareText(text);
}
/** 동작 결과(data)에 붙은 브라우저 일 — 복사 · 공유 · 이동 */
export async function runClientEffect(data: Record<string, unknown> | undefined): Promise<void> {
  if (!data) return;
  const copy = data.copy as { text?: string; clearAfterMs?: number | null } | undefined;
  if (copy?.text) await copyText(copy.text, Boolean(copy.clearAfterMs));
  const share = data.share as { kind?: string; text?: string; card?: string } | undefined;
  if (share?.kind === "text" && share.text) await shareText(share.text);
  if (share?.kind === "image" && share.card) await shareCard(share.card, "");
  const to = safeNextPath(typeof data.go === "string" ? data.go : null);
  if (to) window.location.assign(to);
}
