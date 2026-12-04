import { CHARACTER_TABLE, characterScreen } from "../../../lib/character/actions";
import { characterEnabled } from "../../../lib/character/config";
import { characterContext } from "../../../lib/character/server";
import { systemActionsHandlers } from "../../../lib/system-actions/route";

export const runtime = "nodejs";

/* AI 캐릭터 · 놀이 — GET 화면 · POST 동작(save_character_name · set_character_body …). 운영자만 + CHARACTER_ENABLED. AI 를 부르지 않는다 */
export const { GET, POST } = systemActionsHandlers({
  bucket: "character", enabled: () => characterEnabled(), table: CHARACTER_TABLE,
  context: (identity) => characterContext(identity),
  screen: async (ctx) => characterScreen(await ctx.store.read(ctx.owner)),
});
