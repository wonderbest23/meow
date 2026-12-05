import { systemActionsHandlers } from "../../../lib/system-actions/route";
import { VAULT_INFO_TABLE, vaultInfoScreen } from "../../../lib/vault-info/actions";
import { vaultInfoEnabled } from "../../../lib/vault-info/config";
import { vaultInfoContext } from "../../../lib/vault-info/server";

export const runtime = "nodejs";

/* 금고 주소 · 전화번호 · 카드 이름표 — GET 화면 · POST 동작(vault_put_address 등). 운영자만 + VAULT_INFO_ENABLED. AI 를 부르지 않는다 */
export const { GET, POST } = systemActionsHandlers({
  bucket: "vault-info", enabled: () => vaultInfoEnabled(), table: VAULT_INFO_TABLE,
  context: (identity) => vaultInfoContext(identity),
  screen: async (ctx) => vaultInfoScreen(await ctx.store.read(ctx.owner)),
});
