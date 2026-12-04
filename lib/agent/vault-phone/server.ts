import { isEditorPreviewAccount } from "../../landing/editor-preview";
import { getServerSupabase } from "../../persistence";
import { runnerConfig } from "../remote/config";
import { AGENT_KEY_HEADER } from "../remote/token";
import type { PhoneVaultDeps, RunnerVaultLink } from "./service";
import { supabasePhoneVaultStore } from "./store";
import { accountTagFor, supabasePushStore } from "../../push/app-devices";
import { apnsSender } from "../../push/apns";
import { apnsConfig, pushEnabled } from "../../push/config";
import { fcmConfig, fcmSender } from "../../push/fcm";
import { supabaseTransferStore, transferRequestApns, transferRequestFcm, type TransferDeps, type TransferNotify } from "./transfer";

/* 휴대폰 금고 길의 서버 준비물 — 스위치(PHONE_VAULT_ENABLED) · 운영자 판정 · 운영 DB · 작업 서버 길(x-agent-key, 봉인된 채로 넘기기만) */
export const PHONE_VAULT_ENABLED_ENV = "PHONE_VAULT_ENABLED";
export const phoneVaultEnabled = (env: Record<string, string | undefined> = process.env) => Boolean(env[PHONE_VAULT_ENABLED_ENV]?.trim()) && env[PHONE_VAULT_ENABLED_ENV]!.trim() !== "0";

export function runnerVaultLink(fetcher: typeof fetch = fetch): RunnerVaultLink | null {
  const config = runnerConfig();
  if (!config) return null;
  const call = async (path: string, body?: unknown) => {
    const res = await fetcher(`${config.url}${path}`, { method: body === undefined ? "GET" : "POST", headers: { [AGENT_KEY_HEADER]: config.key, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8000) });
    return { status: res.status, json: await res.json().catch(() => ({})) as Record<string, unknown> };
  };
  return {
    async challenge() {
      const res = await call("/vault/challenge");
      const j = res.json;
      return res.status === 200 && typeof j.node === "string" && typeof j.challenge === "string" && typeof j.issuedAtMs === "number" && typeof j.sealPk === "string" ? { node: j.node, challenge: j.challenge, issuedAtMs: j.issuedAtMs, sealPk: j.sealPk } : null;
    },
    async grant(body) {
      const res = await call("/vault/grant", body);
      if (res.status === 200 && typeof res.json.notAfterMs === "number") return { ok: true, notAfterMs: res.json.notAfterMs };
      return res.status === 409 ? { ok: false, reason: typeof res.json.reason === "string" ? res.json.reason : "rejected" } : null;
    },
    async revoke(body) { return (await call("/vault/revoke", body)).status === 200 ? true : null; },
    async off(body) { return (await call("/vault/off", body)).status === 200 ? true : null; },
  };
}

export function phoneVaultDeps(): PhoneVaultDeps {
  const db = getServerSupabase();
  return { enabled: phoneVaultEnabled(), isOperator: (email) => isEditorPreviewAccount(email), store: db ? supabasePhoneVaultStore(db) : null, runner: runnerVaultLink(), devices: db ? supabasePushStore(db) : null };
}

/** 옮기기 요청 알림 — 앱 알림이 켜져 있고(PUSH_ENABLED) 열쇠가 있는 쪽 기기에만. 없으면 0(옛 휴대폰에서 앱을 열면 연결 화면이 '기다리는 요청'을 찾는다) */
export function transferNotifyFromEnv(): TransferNotify {
  return async (userId, exceptDevice, transferId) => {
    const db = getServerSupabase();
    if (!db || !pushEnabled()) return 0;
    const apns = apnsConfig(), firebase = fcmConfig();
    const sender = apns ? apnsSender(apns) : null, fcm = firebase ? fcmSender(firebase) : null;
    const account = await accountTagFor(userId);
    let sent = 0;
    for (const device of await supabasePushStore(db).list(userId)) {
      if (device.disabledAt || device.deviceId === exceptDevice) continue;
      const result = device.platform === "android" ? await fcm?.send(device.token, transferRequestFcm(transferId, { account })) : await sender?.send(device.token, transferRequestApns(transferId, { account, topic: apns?.topic ?? "com.oneulstart.app" }));
      if (result?.ok) sent += 1;
    }
    return sent;
  };
}

export function phoneVaultTransferDeps(): TransferDeps {
  const db = getServerSupabase();
  return { ...phoneVaultDeps(), transfers: db ? supabaseTransferStore(db) : null, notify: transferNotifyFromEnv() };
}
