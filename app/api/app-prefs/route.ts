import { APP_PREFS_TABLE, appPrefsScreen } from "../../../lib/app-prefs/actions";
import { appPrefsEnabled } from "../../../lib/app-prefs/config";
import { appPrefsContext } from "../../../lib/app-prefs/server";
import { systemActionsHandlers } from "../../../lib/system-actions/route";

export const runtime = "nodejs";

/* 앱 설정 동작 — GET 화면 · POST 동작(set_language · tab_layout_move · issue_report …). 운영자만 + APP_PREFS_ENABLED. AI 를 부르지 않는다 */
export const { GET, POST } = systemActionsHandlers({
  bucket: "app-prefs", enabled: () => appPrefsEnabled(), table: APP_PREFS_TABLE,
  context: (identity) => appPrefsContext(identity),
  screen: async (ctx) => appPrefsScreen(await ctx.store.read(ctx.owner)),
});
