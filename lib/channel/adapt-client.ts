/*
 * 곳마다 맞춰 쓰기를 부르는 화면 쪽 한 곳 — 내 채널 화면은 서버를 직접 부르지 않고 이 함수만 쓴다(규칙 시험 scripts/rule-channel-adapt.test.ts).
 * 받은 글은 그 곳의 칸에 맞게 한 번 더 씻는다(cleanVersionText) — 서버가 준 것이라도 화면은 표의 모양만 믿는다.
 * AI 길이라 첫 요청 전에 AI 이용 동의를 묻는다(lib/consent/ai-consent-client.ts 가 window.fetch 를 붙잡는다 — 이 파일은 평범하게 부르기만 한다).
 */
import { POST_PLACES } from "./places";
import { cleanVersionText, type VersionText, type VoiceSample } from "./versions";

export type AdaptBody = {
  kind: string; title: string; body: string; tags: string[]; footer: string; photos: number; places: string[];
  note?: string; style?: string; samples?: VoiceSample[]; current?: Record<string, { title: string; text: string }>;
};
/** 못 쓴 까닭 — 화면은 이 이름을 번역 표(channel.adapt.fail.*)로 바꾼다 */
export type AdaptFail = "login" | "limit" | "consent" | "failed";
export type AdaptAnswer = { ok: true; versions: Record<string, VersionText> } | { ok: false; why: AdaptFail };

export async function askAdapt(body: AdaptBody): Promise<AdaptAnswer> {
  try {
    const response = await fetch("/api/channel/adapt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null) as { versions?: Record<string, unknown>; code?: string; error?: { code?: string } } | null;
    if (response.ok && data?.versions && typeof data.versions === "object") {
      const versions: Record<string, VersionText> = {};
      for (const place of POST_PLACES) {
        const version = body.places.includes(place.id) ? cleanVersionText(place, data.versions[place.id]) : null;
        if (version) versions[place.id] = version;
      }
      return { ok: true, versions };
    }
    const code = data?.error?.code ?? data?.code ?? "";
    return { ok: false, why: response.status === 401 ? "login" : response.status === 429 ? "limit" : code.startsWith("AI_CONSENT") ? "consent" : "failed" };
  } catch { return { ok: false, why: "failed" }; }
}
