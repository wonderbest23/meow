import type { Fetch } from "../connect/oauth";
import type { ContainerStatus, InstagramClient, InstagramEndpoints } from "./api";

/*
 * 가짜 인스타그램 — 시험(scripts/instagram-publish.test.ts)과 합성 미리보기(INSTAGRAM_PREVIEW_FAKE=1)만 쓴다. 바깥으로 아무것도 보내지 않는다.
 * 진짜와 같은 주소 꼴 · 같은 답 꼴로 답하고, 받은 요청을 calls 에 남긴다. knobs 로 실패 · 늦은 준비를 흉내 낸다.
 */
export const FAKE_INSTAGRAM_CLIENT: InstagramClient = { clientId: "990602627938098", clientSecret: "fake-app-secret" };
export const FAKE_INSTAGRAM_ENDS: InstagramEndpoints = { authorize: "https://www.instagram.test/oauth/authorize", token: "https://api.instagram.test/oauth/access_token", graph: "https://graph.instagram.test", version: "v27.0" };
export type FakeCall = { method: string; url: string; body: string; auth: string | null };
export type FakeInstagram = {
  fetch: Fetch;
  calls: FakeCall[];
  /** 올라간 글 — 그릇 번호 순서대로 */
  published: { mediaId: string; containerId: string; caption: string; images: string[] }[];
  knobs: {
    permissions: string; username: string;
    /** 그릇 상태를 읽을 때마다 앞에서부터 하나씩 쓴다(다 쓰면 FINISHED) */
    statuses: ContainerStatus[];
    /** 다음 media_publish 가 답을 주지 않고 끊긴다(글은 올라간다) — 답을 놓친 경우 */
    dropPublishAnswer: boolean;
    /** 모든 Graph 요청이 이 오류로 답한다 */
    graphError: { status: number; code: number; subcode?: number } | null;
    tokenFails: boolean;
    refreshes: number;
  };
};

export function fakeInstagram(): FakeInstagram {
  let serial = 0;
  const next = () => `179000000${String(++serial).padStart(8, "0")}`;
  const containers = new Map<string, { caption: string; images: string[]; published: boolean }>();
  const calls: FakeCall[] = [], published: FakeInstagram["published"] = [];
  const knobs: FakeInstagram["knobs"] = { permissions: "instagram_business_basic,instagram_business_content_publish", username: "our.flower.shop", statuses: [], dropPublishAnswer: false, graphError: null, tokenFails: false, refreshes: 0 };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetcher: Fetch = async (input, init) => {
    const url = new URL(input), method = (init?.method ?? "GET").toUpperCase(), body = typeof init?.body === "string" ? init.body : "";
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ method, url: input, body, auth });
    if (url.href.startsWith(FAKE_INSTAGRAM_ENDS.token)) {
      const form = new URLSearchParams(body);
      if (knobs.tokenFails || form.get("client_secret") !== FAKE_INSTAGRAM_CLIENT.clientSecret || !form.get("code")) return json(400, { error_type: "OAuthException", code: 400, error_message: "Matching code was not found or was already used" });
      return json(200, { data: [{ access_token: "short-token", user_id: "1020304050", permissions: knobs.permissions }] });
    }
    if (url.origin !== new URL(FAKE_INSTAGRAM_ENDS.graph).origin) return json(404, {});
    if (url.pathname === "/access_token") return url.searchParams.get("access_token") === "short-token" && url.searchParams.get("client_secret") === FAKE_INSTAGRAM_CLIENT.clientSecret ? json(200, { access_token: "long-token-1", token_type: "bearer", expires_in: 5183944 }) : json(400, { error: { code: 190 } });
    if (url.pathname === "/refresh_access_token") { knobs.refreshes += 1; return json(200, { access_token: `long-token-${knobs.refreshes + 1}`, token_type: "bearer", expires_in: 5183944 }); }
    if (knobs.graphError) return json(knobs.graphError.status, { error: { message: "fake", code: knobs.graphError.code, error_subcode: knobs.graphError.subcode } });
    if (!auth || !/^Bearer long-token-\d+$/.test(auth)) return json(400, { error: { message: "bad token", code: 190 } });
    const path = url.pathname.replace(/^\/v[0-9.]+\//, "").split("/");
    if (method === "GET" && path[0] === "me") return json(200, { user_id: "17841400000000001", username: knobs.username, id: "9988" });
    if (method === "POST" && path[1] === "media") {
      const sent = JSON.parse(body || "{}") as Record<string, unknown>, id = next();
      if (sent.media_type === "CAROUSEL") containers.set(id, { caption: String(sent.caption ?? ""), images: String(sent.children ?? "").split(",").flatMap((child) => containers.get(child)?.images ?? []), published: false });
      else containers.set(id, { caption: String(sent.caption ?? ""), images: [String(sent.image_url ?? "")], published: false });
      return json(200, { id });
    }
    if (method === "POST" && path[1] === "media_publish") {
      const sent = JSON.parse(body || "{}") as Record<string, unknown>, container = containers.get(String(sent.creation_id));
      if (!container || container.published) return json(400, { error: { message: "bad container", code: 9007 } });
      container.published = true;
      const mediaId = next();
      published.push({ mediaId, containerId: String(sent.creation_id), caption: container.caption, images: container.images });
      if (knobs.dropPublishAnswer) { knobs.dropPublishAnswer = false; throw new TypeError("fetch failed"); }
      return json(200, { id: mediaId });
    }
    if (method === "GET" && url.searchParams.get("fields") === "status_code") {
      const container = containers.get(path[0]);
      if (!container) return json(400, { error: { message: "no container", code: 100 } });
      return json(200, { status_code: container.published ? "PUBLISHED" : knobs.statuses.shift() ?? "FINISHED", id: path[0] });
    }
    if (method === "GET" && url.searchParams.get("fields") === "permalink") return json(200, { permalink: `https://www.instagram.com/p/fake${path[0].slice(-6)}/`, id: path[0] });
    return json(404, { error: { message: "unknown", code: 100 } });
  };
  return { fetch: fetcher, calls, published, knobs };
}
