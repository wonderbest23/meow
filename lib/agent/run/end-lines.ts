/*
 * 끝난 알림 본문에 싣는 사이트 이름 — 주소의 호스트만. 작업 서버(core.ts) · 이벤트 받기(lib/agent/remote/events.ts)가 같은 함수를 쓴다.
 * 끝 문장(ended)은 main 모양 그대로 — 실패 · 멈춤일 때만 싣고 알림이 plainLine 으로 거른다(lib/notify-work/content.ts).
 * 이 파일은 다른 파일을 가져오지 않는다.
 */
/** 사이트 이름 — 주소의 호스트만(경로 · 질의 · 계정 없음). 못 읽으면 null */
export function siteHostOf(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 2000) return null;
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    return /^[a-z0-9.-]{1,253}$/.test(host) && host.includes(".") ? host : null;
  } catch { return null; }
}
