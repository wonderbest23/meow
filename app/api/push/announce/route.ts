import { announceRoute } from "../../../../lib/push/notice-routes";

export const runtime = "nodejs";

// lib/push/notice-routes.ts 참고(운영자 + WEB_PUSH_ENABLED 일 때만 · AI 없음)
export const POST = (request: Request) => announceRoute(request);
