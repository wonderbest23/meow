import { ALIGO_RELAY_PATH, aligoRelaySignature } from "./sms/aligo";
import type { Fetch } from "./sms/port";

/*
 * 가짜 업체(솔라피 · 모두싸인) — 시험과 합성 미리보기용 fetch. 아무 데도 나가지 않는다(실제 업체 · 문자 · 서명 0). 열쇠가 필요 없다.
 * 진짜 연결 코드(sms/solapi.ts · esign/modusign.ts)를 그대로 지나게 하려고 HTTP 모양으로 답한다. 받은 요청은 calls 에 남는다(시험이 열쇠 · 번호가 어디로 갔는지 본다).
 *   열쇠   솔라피 apiKey 가 'BAD' 로 시작하거나 모두싸인 apiKey 가 'BAD' 로 시작하면 403(열쇠 틀림)
 *   서명   문서 상태는 status 로 바꾼다(기본 ON_GOING). COMPLETED 면 서명본 주소가 같이 온다
 *   알리고 우리 중계 서버의 새 길(ALIGO_RELAY_PATH · 어느 주소든)을 흉내 낸다 — 알리고 열쇠(key)가 'BAD' 로 시작하면 알리고 거절(-101).
 *          relaySecret 을 주면 서명까지 같은 열쇠로 확인하고(틀리면 401 · relayRejected 를 센다), 없으면(합성 미리보기) 머리줄 모양만 본다
 */
export type FakeVendorCall = { url: string; method: string; headers: Record<string, string>; body: string };
export type FakeVendors = { fetch: Fetch; calls: FakeVendorCall[]; setDocStatus(status: string): void; readonly relayRejected: number };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const FAKE_PDF = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% fake signed copy\n%%EOF\n";

export function fakeVendors(opts: { relaySecret?: string } = {}): FakeVendors {
  const calls: FakeVendorCall[] = [];
  let docStatus = "ON_GOING", relayRejected = 0;
  const fetcher: Fetch = async (input, init) => {
    const url = String(input), method = (init?.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    calls.push({ url, method, headers, body: typeof init?.body === "string" ? init.body : "" });
    const auth = headers.Authorization ?? headers.authorization ?? "";
    const path = new URL(url).pathname;
    if (url.startsWith("https://api.solapi.com/")) {
      if (!/^HMAC-SHA256 apiKey=[^,]+, date=[^,]+, salt=[0-9a-f]{12,128}, signature=[0-9a-f]{64}$/.test(auth)) return json({ errorCode: "SignatureDoesNotMatch" }, 403);
      if (/apiKey=BAD/.test(auth)) return json({ errorCode: "InvalidAPIKey" }, 403);
      if (path === "/cash/v1/balance") return json({ accountId: "fake", balance: 12000, point: 0, balanceOnly: 12000 });
      if (path === "/senderid/v1/numbers/active") return json([{ handleKey: "SID_fake", phoneNumber: "01099990000", status: "ACTIVE" }]);
      if (path === "/kakao/v2/channels") return json({ channelList: [{ channelId: "KA01PFFAKE0001", channelName: "가짜 채널" }] });
      if (path === "/kakao/v2/templates/sendable") return json([{ templateId: "TPFAKE01", name: "예약 확인", channelId: "KA01PFFAKE0001", content: "#{이름}님, #{날짜} 예약이 확인됐어요.", variables: [{ name: "이름" }, { name: "날짜" }], status: "APPROVED" }]);
      if (path === "/messages/v4/send-many/detail" && method === "POST") {
        const count = (JSON.parse(String(init?.body ?? "{}")) as { messages?: unknown[] }).messages?.length ?? 0;
        return json({ failedMessageList: [], groupInfo: { groupId: "G_fake", count: { registeredSuccess: count, registeredFailed: 0 } } });
      }
      return json({ errorCode: "NotFound" }, 404);
    }
    if (url.startsWith("https://api.modusign.co.kr/")) {
      if (!auth.startsWith("Basic ")) return json({ message: "Unauthorized" }, 401);
      const [, key = ""] = atob(auth.slice(6)).split(":");
      if (key.startsWith("BAD")) return json({ message: "Unauthorized" }, 401);
      if (path === "/user") return json({ id: "u_fake", name: "가짜", email: "fake@example.invalid" });
      if (path === "/documents" && method === "POST") return json({ id: "doc_fake_0001", title: "fake", status: "ON_GOING" }, 201);
      if (path === "/documents/doc_fake_0001") return json({ id: "doc_fake_0001", status: docStatus, file: { downloadUrl: "https://files.modusign.example/fake-signed.pdf" } });
      return json({ message: "Not found" }, 404);
    }
    if (path === ALIGO_RELAY_PATH && method === "POST") {
      const time = headers["x-oneul-time"] ?? "", mac = headers["x-oneul-signature"] ?? "", body = typeof init?.body === "string" ? init.body : "";
      const signed = /^\d{10}$/.test(time) && /^[0-9a-f]{64}$/.test(mac) && (!opts.relaySecret || mac === await aligoRelaySignature(opts.relaySecret, time, body));
      if (!signed) { relayRejected++; return json({ status: "blocked", code: "SIGNATURE_INVALID" }, 401); }
      const data = JSON.parse(body || "{}") as { op?: string; key?: string; receivers?: unknown[]; msgType?: string };
      if (String(data.key ?? "").startsWith("BAD")) return json({ status: "rejected", code: "ALIGO_REJECTED_-101", op: data.op, resultCode: -101 });
      if (data.op === "remain") return json({ status: "accepted", code: "REMAIN_OK", op: "remain", resultCode: 1, sms: 500, lms: 200, mms: 50 });
      if (data.op === "send") return json({ status: "accepted", code: "PROVIDER_ACCEPTED", op: "send", resultCode: 1, success: data.receivers?.length ?? 0, failed: 0, msgId: "fake-1", msgType: data.msgType });
      return json({ status: "blocked", code: "INVALID_REQUEST" }, 400);
    }
    if (url === "https://files.modusign.example/fake-signed.pdf") return new Response(new TextEncoder().encode(FAKE_PDF), { status: 200, headers: { "Content-Type": "application/pdf" } });
    return json({ message: "fake vendors: unknown host" }, 404);
  };
  return { fetch: fetcher, calls, setDocStatus: (status) => { docStatus = status; }, get relayRejected() { return relayRejected; } };
}
