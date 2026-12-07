import type { SealedRefView } from "../run/types";
import type { SealedVault } from "../vault-sealed/vault";
import { cleanOpenedSecret, cleanOpenedTotp, cleanVaultItem } from "./items";
import { openFromBrowser, type TransitBox, type TransitField } from "./transit";

/*
 * 작업 서버 쪽 — 손님 브라우저가 잠가 보낸 항목을 열어 곧바로 금고에 봉인한다(POST /vault/item, scripts/agent-runner/remote/core.ts).
 *   상자를 여는 개인키(AGENT_VAULT_TRANSIT_KEY)와 금고 열쇠(AGENT_VAULT_KEY)는 이 서버에만 있다. 연 값은 이 함수 밖으로 나가지 않는다(답 · 로그에 없음).
 *   2단계 키는 연 뒤 base32 검사 — 틀리면 아무것도 저장하지 않는다. 로그인의 빈 칸은 기존 값 유지(vault.saveLogin).
 * 돌려주는 것은 겉모습(번호 · 자리 · 종류 · 이름)뿐. 틀리면 어느 칸인지만.
 */
export type RunnerSaveResult = { ok: true; saved: SealedRefView[] } | { ok: false; field: string };

export async function saveVaultItemOnRunner(vault: SealedVault, privateKey: CryptoKey, owner: string, raw: unknown): Promise<RunnerSaveResult> {
  const clean = cleanVaultItem(raw);
  if (!clean.ok) return clean;
  const item = clean.item;
  const opened = async (field: TransitField, box: TransitBox) => { try { return await openFromBrowser(privateKey, field, box); } catch { return null; } };
  if (item.kind === "login") {
    const password = item.password ? cleanOpenedSecret(await opened("password", item.password) ?? "") : undefined;
    if (password === null) return { ok: false, field: "password" };
    const seed = item.totp ? cleanOpenedTotp(await opened("totp", item.totp) ?? "") : undefined;
    if (seed === null) return { ok: false, field: "totp" };
    const saved: SealedRefView[] = [];
    if (item.username || password) {
      try { saved.push(await vault.saveLogin(owner, item.site, { ...(item.username ? { username: item.username } : {}), ...(password ? { password } : {}) })); }
      catch { return { ok: false, field: item.username ? "password" : "username" }; }
    }
    if (seed) saved.push(await vault.putTotp(owner, item.site, seed));
    return { ok: true, saved };
  }
  if (item.kind === "app_password") {
    const password = cleanOpenedSecret(await opened("app_password", item.password) ?? "");
    if (!password) return { ok: false, field: "password" };
    return { ok: true, saved: [await vault.putAppPassword(owner, item.provider, item.username, password)] };
  }
  if (item.kind === "api_key") {
    const key = cleanOpenedSecret(await opened("api_key", item.apiKey) ?? "");
    if (!key) return { ok: false, field: "apiKey" };
    return { ok: true, saved: [await vault.putApiKey(owner, item.provider, key)] };
  }
  if (item.kind === "address") { const { kind: _kind, ...facts } = item; return { ok: true, saved: [await vault.putAddress(owner, facts)] }; }
  const { kind: _kind, ...facts } = item;
  return { ok: true, saved: [await vault.putPhone(owner, facts)] };
}
