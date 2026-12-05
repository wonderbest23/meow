import { ALL_TABLE, socialScreen } from "../../../lib/social/actions";
import { socialEnabled } from "../../../lib/social/config";
import { socialContext } from "../../../lib/social/server";
import { systemActionsHandlers } from "../../../lib/system-actions/route";

export const runtime = "nodejs";

/* 사람끼리 · 가입 · 프로필 — GET 화면 · POST 동작(friend_request_send · profile_update …). 운영자만 + SOCIAL_ENABLED. AI 를 부르지 않는다 */
export const { GET, POST } = systemActionsHandlers({
  bucket: "social", enabled: () => socialEnabled(), table: ALL_TABLE,
  context: (identity, request) => socialContext(identity, request),
  screen: (ctx) => socialScreen(ctx),
});
