"use client";

import { useEffect, useState } from "react";
import type { AccountInfoRow, ConsentRow } from "../../lib/consent/account-consents";

/*
 * 내 계정 한 번 읽기(GET /api/account/consents) — 계정 정보 줄(화면)과 동의 표(AccountConsents)가 같은 답을 나눠 쓴다(요청 한 번).
 * null = 읽는 중 · "failed" = 못 읽음(빈 표로 보이지 않게)
 */
export type AccountProfile = { info: AccountInfoRow[]; consents: ConsentRow[] };
let pending: Promise<AccountProfile | "failed"> | null = null;
let startedAt = 0;
/** 같은 화면을 그리는 동안(2초 안)의 두 번째 읽기는 첫 요청을 함께 쓴다 — 다시 들어오면 새로 읽는다 */
const SHARE_MS = 2_000;

export function loadAccountProfile(fresh = false): Promise<AccountProfile | "failed"> {
  if (!pending || fresh || Date.now() - startedAt > SHARE_MS) {
    startedAt = Date.now();
    pending = fetch("/api/account/consents", { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: AccountProfile | null) => (body && Array.isArray(body.info) && Array.isArray(body.consents) ? body : "failed" as const))
      .catch(() => "failed" as const);
  }
  return pending;
}

export function useAccountProfile(enabled: boolean): AccountProfile | "failed" | null {
  const [profile, setProfile] = useState<AccountProfile | "failed" | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadAccountProfile().then((value) => { if (alive) setProfile(value); });
    return () => { alive = false; };
  }, [enabled]);
  return profile;
}
