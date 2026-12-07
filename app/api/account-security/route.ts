import { accountSecurityScreen, ACCOUNT_SECURITY_TABLE } from "../../../lib/account-security/actions";
import { accountSecurityEnabled } from "../../../lib/account-security/config";
import { accountSecurityContext } from "../../../lib/account-security/server";
import { systemActionsHandlers } from "../../../lib/system-actions/route";

export const runtime = "nodejs";

/* 계정 보호 — GET 화면 · POST 동작(2단계 인증 · 인증 앱 · 본인 확인 · 로그인된 기기 · 나라 · 사업 데이터 초기화). 운영자만 + ACCOUNT_SECURITY_ENABLED. AI 를 부르지 않는다 */
export const { GET, POST } = systemActionsHandlers({
  bucket: "account-security", enabled: () => accountSecurityEnabled(), table: ACCOUNT_SECURITY_TABLE,
  context: (identity) => accountSecurityContext(identity),
  screen: async (ctx) => accountSecurityScreen(await ctx.store.read(ctx.owner), await ctx.sessions.list(ctx.userId), ctx.sessionId, ctx.now),
});
