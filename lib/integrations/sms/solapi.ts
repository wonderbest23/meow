import { IntegrationError, vendorJson, type Fetch, type SmsKeys, type SmsPort, type SmsTemplate, type TextMessage } from "./port";

/*
 * 솔라피 — 공식 문서(solapi.com/developers/api/…, 2026-12-08 읽음)에서 확인한 끝점만 쓴다. WebCrypto 만(Cloudflare Workers).
 *   인증      authentication-api-key: "Authorization: HMAC-SHA256 apiKey=…, date=<ISO 8601>, salt=<12~64바이트>, signature=<hex>"
 *             signature = HMAC-SHA256(key = API Secret, data = date + salt). 서버 시각 ±15분 · 같은 signature 재사용 금지 → 부를 때마다 새 salt
 *   잔액      getBalance: GET /cash/v1/balance → balance(원 + 예치금) · balanceOnly(잔액)
 *   발신번호  managementSenderid-getActiveSenderids: GET /senderid/v1/numbers/active → [{ phoneNumber, status: ACTIVE }]
 *   채널      kakao-kakaoChannels-getChannelList: GET /kakao/v2/channels → { channelList: [{ channelId, channelName }] }
 *   템플릿    templates-getTemplateList-getSendableTemplates: GET /kakao/v2/templates/sendable → [{ templateId, name, channelId, content, variables: [{ name }] }]
 *             (승인 · 휴면 아님 · 숨김 아님만 온다)
 *   보내기    messages: POST /messages/v4/send-many/detail { messages: [...] } — 종류(type)를 우리가 정하고 autoTypeDetect 는 끈다(SMS 90바이트 · LMS 2,000바이트).
 *             알림톡(messages-ata): type ATA · kakaoOptions { pfId, templateId, variables: { "#{이름}": 값 }, disableSms: true } — 실패 때 문자로 대신 보내지 않는다(모르는 요금이 나가지 않게)
 *             답의 groupInfo.count.registeredSuccess · registeredFailed 만 읽는다
 * 확인 못 한 것: pfId 가 채널 목록의 channelId 와 같은 값인지 — 문서 예시 모양(KA01PF…)이 같아 그 값을 쓴다. 실제 열쇠로 한 번 확인할 것(보고서).
 */
export const SOLAPI_BASE = "https://api.solapi.com";
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export async function solapiAuthorization(apiKey: string, apiSecret: string, now: Date, salt?: string): Promise<string> {
  const date = now.toISOString();
  const nonce = salt ?? hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey("raw", encoder.encode(apiSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = hex(await crypto.subtle.sign("HMAC", key, encoder.encode(date + nonce)));
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${nonce}, signature=${signature}`;
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

export function solapiPort(fetcher: Fetch, now: () => Date = () => new Date()): SmsPort {
  const call = async (keys: SmsKeys, method: "GET" | "POST", path: string, body?: unknown) => {
    if (!keys.apiKey || !keys.apiSecret) throw new IntegrationError("bad_key", "열쇠가 없어요.");
    let response: Response;
    try {
      response = await fetcher(`${SOLAPI_BASE}${path}`, {
        method, headers: { Authorization: await solapiAuthorization(keys.apiKey, keys.apiSecret, now()), "Content-Type": "application/json; charset=utf-8", Accept: "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw new IntegrationError("vendor_down", "업체에 닿지 못했어요. 잠시 뒤 다시 해 주세요."); }
    return vendorJson(response);
  };
  return {
    id: "solapi",
    async check(keys) { await call(keys, "GET", "/cash/v1/balance"); },
    async status(keys) {
      const [cash, senders, channels] = await Promise.all([
        call(keys, "GET", "/cash/v1/balance") as Promise<{ balance?: unknown }>,
        call(keys, "GET", "/senderid/v1/numbers/active").catch(() => []) as Promise<unknown>,
        call(keys, "GET", "/kakao/v2/channels").catch(() => ({})) as Promise<{ channelList?: unknown }>,
      ]);
      return {
        balance: typeof cash?.balance === "number" && Number.isFinite(cash.balance) ? Math.round(cash.balance) : null,
        senders: (Array.isArray(senders) ? senders : []).map((row) => str((row as { phoneNumber?: unknown }).phoneNumber).replace(/\D/g, "")).filter((number) => /^0\d{7,11}$/.test(number)).slice(0, 20),
        channels: (Array.isArray(channels?.channelList) ? channels.channelList : []).map((row) => ({ id: str((row as { channelId?: unknown }).channelId), name: str((row as { channelName?: unknown }).channelName).slice(0, 40) })).filter((row) => row.id).slice(0, 20),
      };
    },
    async templates(keys) {
      const rows = await call(keys, "GET", "/kakao/v2/templates/sendable");
      return (Array.isArray(rows) ? rows : []).flatMap((row): SmsTemplate[] => {
        const one = row as { templateId?: unknown; name?: unknown; channelId?: unknown; content?: unknown; variables?: unknown };
        const id = str(one.templateId), channelId = str(one.channelId), content = str(one.content);
        if (!id || !channelId || !content) return [];
        const variables = (Array.isArray(one.variables) ? one.variables : []).map((item) => str((item as { name?: unknown }).name)).filter(Boolean);
        return [{ id, name: str(one.name).slice(0, 60) || id, channelId, content: content.slice(0, 1000), variables }];
      }).slice(0, 100);
    },
    async send(keys, message: TextMessage) {
      const messages = message.to.map((to) => (message.kind === "ATA"
        ? { to, from: message.from, type: "ATA", autoTypeDetect: false, kakaoOptions: { pfId: message.channelId, templateId: message.templateId, variables: Object.fromEntries(Object.entries(message.variables).map(([name, value]) => [`#{${name}}`, value])), disableSms: true } }
        : { to, from: message.from, text: message.text, type: message.kind, autoTypeDetect: false }));
      const out = await call(keys, "POST", "/messages/v4/send-many/detail", { messages }) as { groupInfo?: { count?: { registeredSuccess?: unknown; registeredFailed?: unknown } }; failedMessageList?: unknown };
      const count = out?.groupInfo?.count;
      const failed = typeof count?.registeredFailed === "number" ? count.registeredFailed : Array.isArray(out?.failedMessageList) ? out.failedMessageList.length : 0;
      const accepted = typeof count?.registeredSuccess === "number" ? count.registeredSuccess : Math.max(0, message.to.length - failed);
      return { accepted, failed };
    },
  };
}
