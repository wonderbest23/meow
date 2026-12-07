/** 토큰 본문에 확인값(nonce)이 들어 있는가 — 들어 있을 때만 원본을 Supabase 에 넘긴다(둘 중 하나만 있으면 Supabase 가 거절한다) */
export function idTokenHasNonce(token: string): boolean {
  try {
    const body = token.split(".")[1] ?? "";
    const json = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(body.length / 4) * 4, "="))) as { nonce?: unknown };
    return typeof json.nonce === "string" && json.nonce.length > 0;
  } catch { return false; }
}

