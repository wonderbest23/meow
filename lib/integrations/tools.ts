import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { checkPhoneNumber } from "../phone/number";
import { askPromises, askSigner, holdUnready, OWN_SIGN_SHAPE, runOwnSignature, showPromises, showSignedDocument, signerFromDocument, signShown } from "../sign-link/tool";
import { makeSignDocument } from "../artifacts/talk";
import { agreedFields, agreedTo, heardOf, keepsPromises, ofThisTalk, personValues, saidWith, strayOf, whoseContract } from "./contract-person";
import { askWhich, differs, documentHere, refusedIn, spokenDocument, toldTerms, whichContract, noContract, type Which, misnamed } from "./which-contract";
import { notWritten } from "./not-written";
import { carriesTerms, owedBlanks, signAllTerms, signFlowKind, signTermsGate } from "./sign-follow";
import { givenFields, kindFields, kindTitle, readFields, signerField } from "./document-fields";
import { movedFields, onlySigning, openPromises, promiseFields, termsOn, touches, writtenPromises } from "./document-promises";
import { documentKind, isDocumentAskText, missingDocumentAsk, preDocumentAsk, type DocumentAskKind } from "./document-asks";
import { INTEGRATIONS_HREF, type TalkOutboundCard } from "./card";
import { providersFor, type IntegrationEntry } from "./catalog";
import type { Signer } from "./esign/port";
import type { SmsTemplate } from "./sms/port";
import { AD_REFUSAL, checkRecipients, fillTemplate, isAdText, NIGHT_REFUSAL, quietHours, showNumber, textEstimate, textKind, type TextKind } from "./text-rules";
import { CARD_LEAD } from "../talk/card-text";

/*
 * AI 도구 둘 — 전화 걸기(place_call)와 같은 세 단: 도구는 **카드만** 낸다(서명된 표를 품은 승인 카드) → 손님이 [보내기] → /api/talk/outbound 가 표를 확인하고 보낸다.
 *   send_text          문자(SMS/LMS) 또는 알림톡(검수된 템플릿만). 받는 번호는 손님이 이 대화에서 말한 휴대폰 번호만 · 20명까지 · 광고 · 밤(21~8시) 거절 · 종류는 바이트로 코드가 · 어림 요금
 *   request_signature  모음함의 문서를 PDF 로 모두싸인 서명 요청. 서명자 이름 · 휴대폰(카카오톡) 또는 메일은 손님이 이 대화에서 말한 것만 · 기한 1~14일
 *   연결 없음          카드 대신 연결 화면을 여는 카드 한 장(mode need) — 열쇠는 AI · 대화에 오지 않는다
 * 손님 계정 · 스위치(INTEGRATIONS_SEND_ENABLED)가 켜졌을 때만 AI 에게 간다(context.integrations — lib/integrations/server.ts). 열쇠는 도구 입력 · 결과 어디에도 없다.
 * 규칙 시험: scripts/integrations-send.test.ts
 */
export type TalkIntegrations = {
  /** 문자 업체 연결 — 없으면 null. senders: 업체에 등록된 활성 발신번호 */
  texting(job?: "sms" | "alimtalk"): Promise<{ entry: IntegrationEntry; senders: string[] } | null>;
  templates(provider: string): Promise<SmsTemplate[]>;
  signing(): Promise<{ entry: IntegrationEntry } | null>;
  /** 모음함 문서 — 번호를 주면 그 항목, 'latest' 면 가장 최근 문서. 이 계정 것만 */
  document(ref: string): Promise<{ artifactId: string; version: number; title: string } | null>;
  /** 승인 전 표에 서명(주인 · 기한은 서버가 채운다) */
  textTicket(spec: { id: string; provider: string; from: string; to: string[]; type: TextKind; text: string; template?: { id: string; channelId: string; values: Record<string, string> } }): Promise<string>;
  signTicket(spec: { id: string; provider: string; artifactId: string; version: number; title: string; signer: Signer; days: number; sender?: string }): Promise<string>;
  /** 자체 서명 링크(SIGN_LINK_ENABLED) — 켜졌으면 request_signature 가 업체 대신 우리 서명 링크 카드를 낸다(lib/sign-link/tool.ts) */
  ownSign?: boolean;
  /** 문자 보내기를 쓸 수 있는가 — 서명 링크만 켜져 있고 보내기 스위치가 꺼졌으면 false(send_text 를 AI 에게 주지 않는다). 없으면 true */
  canText?: boolean;
};

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, max) : "");
const squash = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, "");
const saidIt = (value: string, said: readonly string[]) => { const needle = squash(value); return needle.length > 0 && said.some((line) => squash(String(line ?? "")).includes(needle)); };

function needCard(callId: string, what: "문자" | "전자서명", provider: string): TalkOutboundCard {
  return { kind: "outbound", id: callId, mode: "need", title: what === "문자" ? "문자 업체 연결" : "전자서명 업체 연결", line: "", emoji: "🔗", site: "", rows: [], verb: "연결", question: "", href: `${INTEGRATIONS_HREF}?integration=${provider}` };
}

export const SEND_TEXT_TOOL: TalkTool = {
  name: "send_text", status: "ready", activity: STATUS_WORDS.command,
  when: "the founder asks you to send a text message (문자) or a KakaoTalk 알림톡 to people from their own registered number - information messages only (예약 확인 · 안내 · 결과 알림), never advertising. Only to mobile numbers the founder gave in this chat",
  description: "Prepare a text message (SMS/LMS) or a 알림톡 sent from the founder's own messaging account. This only shows an approval card with the sending number, recipients, the full text, the type and an estimated cost - nothing is sent until the founder taps 보내기 on that card. Information messages only: advertising (광고) texts are refused, and nothing is sent between 21:00 and 08:00 Korea time. For 알림톡 pass `template` (the name of one of the founder's approved templates) and `variables` (value for every #{variable}); otherwise pass `text`.",
  input_schema: { type: "object", properties: {
    to: { type: "array", items: { type: "string" }, description: "1-20 mobile numbers, exactly as the founder wrote them in this chat." },
    text: { type: "string", description: "The full Korean message (for a text). Short and polite; up to 1,000 Korean characters." },
    template: { type: "string", description: "For 알림톡 only: the template name (or id) to use." },
    variables: { type: "object", description: "For 알림톡 only: {variable name: value} for every #{variable} in the template." },
    from: { type: "string", description: "Optional: which registered sending number to use, if the founder said one." },
  }, required: ["to"] },
  ends: (result) => ["waiting_for_approval", "needs_connection"].includes(String((result as { status?: unknown } | null)?.status)),
  available: (context) => Boolean(context.integrations) && context.integrations?.canText !== false,
  async run(context: TalkToolContext, input, callId) {
    const integrations = context.integrations;
    if (!integrations || integrations.canText === false) return { error: "texting is not available right now" };
    const who = checkRecipients(input.to, context.said);
    if (!who.ok) return { error: who.why };
    if (quietHours(context.now())) return { status: "refused", error: NIGHT_REFUSAL };
    const asked = clean(input.template, 80);
    const texting = await integrations.texting(asked ? "alimtalk" : "sms").catch(() => null);
    if (!texting) {
      context.emit({ type: "card", card: needCard(callId, "문자", (asked ? providersFor("alimtalk") : providersFor("sms"))[0]?.id ?? "solapi") });
      context.turn?.say.push(CARD_LEAD.need);
      return { status: "needs_connection", note: "The founder has no messaging account connected. A card that opens the connection screen is shown. Nothing was sent. Your turn ends here." };
    }
    if (!texting.senders.length) return { error: `the founder's messaging account has no registered sending number - tell them to register one in their ${texting.entry.name} console first` };
    const wanted = clean(input.from, 30).replace(/\D/g, "");
    const from = wanted && texting.senders.includes(wanted) ? wanted : texting.senders[0];
    let type: TextKind, text: string, template: { id: string; channelId: string; values: Record<string, string> } | undefined, templateName = "";
    if (asked) {
      if (!texting.entry.jobs.some((job) => job.job === "alimtalk" && job.status === "ready")) return { error: "알림톡 is not available for this account" };
      const list = await integrations.templates(texting.entry.id).catch(() => []);
      const found = list.find((row) => row.id === asked || row.name === asked);
      if (!found) return { error: list.length ? `use one of the founder's approved templates: ${list.map((row) => row.name).slice(0, 20).join(", ")}` : "the founder has no approved 알림톡 template - send a normal text instead or ask them to get a template approved" };
      const filled = fillTemplate(found.content, found.variables, input.variables);
      if (!filled.ok) return { error: filled.why };
      type = "ATA"; text = filled.text; template = { id: found.id, channelId: found.channelId, values: filled.values }; templateName = found.name;
    } else {
      text = clean(input.text, 1200);
      if (!text) return { error: "write the message text" };
      if (isAdText(text)) return { status: "refused", error: AD_REFUSAL };
      const kind = textKind(text);
      if (!kind) return { error: "the text is too long - keep it under 1,000 Korean characters" };
      type = kind;
    }
    const estimate = textEstimate(texting.entry, type, who.to.length);
    const ticket = await integrations.textTicket({ id: callId, provider: texting.entry.id, from, to: who.to, type, text, ...(template ? { template } : {}) });
    const rows = [
      { name: "보내는 번호", value: showNumber(from) },
      { name: "받는 사람", value: who.to.map(showNumber).join(", ") },
      ...(templateName ? [{ name: "템플릿", value: templateName }] : []),
      { name: "글", value: text },
      { name: "종류", value: type === "ATA" ? "알림톡" : type === "SMS" ? "단문(SMS)" : "장문(LMS)" },
      ...(estimate ? [{ name: "요금", value: estimate.line }] : []),
    ];
    const title = type === "ATA" ? "알림톡 보내기" : "문자 보내기";
    context.emit({ type: "card", card: { kind: "outbound", id: callId, mode: "text", title, line: `${who.to.length}명에게 보낼게요.`, emoji: "✉️", site: texting.entry.name, rows, verb: "보내기", question: "이대로 보낼까요?", ticket } });
    context.turn?.say.push(CARD_LEAD.text);
    return { status: "waiting_for_approval", sent: false, recipients: who.to.length, type, note: "Only an approval card is shown. Nothing has been sent. It is sent only when the founder taps 보내기 on the card. Do not say you sent it. Your turn ends here." };
  },
};

/** 이번 말이 그 문서를 제목의 낱말로 짚었나('방금 만든 견적서') — 표의 종류 이름에도 든 낱말('계약서')은 빼고 본다 */
const titled = (title: string, kind: DocumentAskKind, line: string) => (title.match(/[가-힣A-Za-z]{2,}/g) ?? []).some((word) => line.includes(word) && !kind.names.some((name) => name.replace(/\s+/g, "").includes(word)));
/** 문서가 아직 없을 때 — AI 가 묻지 말고 먼저 이 도구를 부른다(무엇을 물을지는 표 · 코드가 정한다 — lib/integrations/document-asks.ts) */
export const DOCUMENT_FIRST = "If the document is not in 모음함 yet (for example a 근로계약서 still to be made), call this tool straight away with document \"latest\" and write nothing before it: the service itself asks the founder the fixed details for that document type.";
export const REQUEST_SIGNATURE_TOOL: TalkTool = {
  name: "request_signature", status: "ready", activity: STATUS_WORDS.command,
  when: "the founder asks you to get a document from their 모음함 (contract, 근로계약서, 약정서 …) signed electronically by someone - only for a person whose name the founder gave in this chat",
  description: "Prepare an electronic signature request (모두싸인, from the founder's own account) for a document in the founder's 모음함. This only shows an approval card with the document name, signer, where the request goes and the deadline - nothing is sent until the founder taps the card button. `document`: the 모음함 item id, or \"latest\" for the document just made in this chat. `signer_name` and `signer_contact` (a mobile number → sent by KakaoTalk, or an email) exactly as the founder wrote them. `days`: 1-14 (default 7). " + DOCUMENT_FIRST,
  input_schema: { type: "object", properties: {
    document: { type: "string", description: "모음함 item id, or \"latest\"." },
    signer_name: { type: "string", description: "Signer's name as the founder wrote it." },
    signer_contact: { type: "string", description: "Signer's mobile number or email, exactly as the founder wrote it." },
    days: { type: "number", description: "Days the signer has to sign (1-14, default 7)." },
  }, required: ["document", "signer_name", "signer_contact"] },
  ends: (result) => ["waiting_for_approval", "needs_connection", "needs_details"].includes(String((result as { status?: unknown } | null)?.status)),
  available: (context) => Boolean(context.integrations),
  // 자체 서명 링크가 켜졌을 때만 설명 · 입력 모양이 바뀐다(받을 곳 없음). 꺼져 있으면 위 설명 · 모양 그대로
  shape: (context) => (context.integrations?.ownSign ? OWN_SIGN_SHAPE : null),
  // AI 를 부르기 전 — 이번 말이 표의 문서 종류 + 서명 부탁이고 그 문서가 없으면 고정 목록을 코드가 쓴다(AI 가 이 도구를 부르지 않아도 · 2026-12-10 점검 6차 23)
  before: (context) => preDocumentAsk(context, documentHere),
  // 지난 차례가 이 도구가 쓴 고정 목록이면 엔진이 배경으로 표시한다(새 주제 차례에 앞 서명 건을 끌어오지 않게 · 2026-12-10 점검 7차 1)
  wrote: isDocumentAskText,
  async run(context: TalkToolContext, input, callId) {
    const integrations = context.integrations;
    if (!integrations) return { error: "signature requests are not available right now" };
    // 문서가 아직 없고 이번 말이 표의 문서 종류(근로계약서 …)면 고정 목록을 코드가 묻는다(lib/integrations/document-asks.ts — 2026-12-09 점검 5차 23)
    const missing = await missingDocumentAsk(context, clean(input.document, 60), documentHere);
    if (missing) return missing;
    // 서명할 문서는 이번 대화의 조건을 담은 것 — 아니면 이번 조건으로 새로 만들어(문서 카드) 그 문서로 서명 카드(14차 23)
    //   누구의 계약서인지 먼저 정한다 — 손님이 이름을 댔으면 맨 위 문서가 아니라 그 사람의 것(lib/integrations/contract-person.ts)
    //   서명 부탁을 처음 한 말이 멀어졌으면(서명 흐름의 말은 최근 넷까지) 가리킨 문서의 종류로 본다
    const given = clean(input.document, 60), top = context.artifacts ? await integrations.document(given || "latest").catch(() => null) : null;
    //   맨 위 문서를 넘겼는데 손님은 다른 종류의 문서를 말했으면 그 문서다('계약서 서명 받아 주세요' — 맨 위는 방금 만든 견적서)
    const spoken = !given || given === "latest" ? await spokenDocument(context, top) : null, aimed = spoken ? await integrations.document(spoken).catch(() => null) ?? top : top;
    if (spoken && aimed !== top) input = { ...input, document: spoken };
    const flow = context.artifacts ? signFlowKind(context.said) ?? documentKind(aimed?.title ?? "") : null;
    const hint = { asked: input.signer_name ?? "", id: given && given !== "latest" ? given : null }, found = flow ? await whoseContract(context, flow, hint) : null;
    //   가리킨 것이 다른 종류의 문서(방금 만든 견적서)면 그 문서다 — 이번 말이 이 계약서의 조건을 주었거나 그 계약서의 사람만 짚었을 때가 아니면(2026-12-28 독립 대조)
    const whose = found && aimed && documentKind(aimed.title)?.id !== found.kind.id && !signTermsGate(context) && !(found.id && found.named && !titled(aimed.title, found.kind, String(context.said.at(-1) ?? ""))) ? null : found;
    //   그 사람의 계약서가 없는데 이름을 바로잡는 말일 수도 있으면 — 쓰지 않고 묻는다(lib/integrations/which-contract.ts)
    const which = whose ? await whichContract(context, whose.kind, hint, "sign") : null;
    if (which?.stop) return which.stop;
    if (which?.whose.id) input = { ...input, document: which.whose.id };
    const fresh = which ? await freshSignDocument(context, which, clean(input.document, 60), callId) : null;
    // 서명 흐름이 끝난 뒤(되물음이 길어졌을 때) 코드가 새로 쓴 계약서면 곧바로 그 계약서의 서명으로 — 만들기만 하고 끝내면 AI 가 다시 부른 서명이 앞 직원의 계약서로 갔다(2026-12-28)
    if (fresh && fresh.sign !== "model" && !(fresh.status === "made" && !fresh.sign && fresh.artifact_id)) return fresh.sign ? { ...fresh, status: fresh.sign === "card" ? "waiting_for_approval" : "needs_details", narrated: true } : fresh;
    if (fresh) input = { ...input, document: fresh.artifact_id };
    if (integrations.ownSign) return runOwnSignature(context, input, callId);
    // 서명할 사람은 문서의 칸 값(칸 표가 있는 종류 — 17차 23). 표가 없는 종류만 AI 가 넘긴 이름(손님이 말한 것)
    const ref = await integrations.document(clean(input.document, 60) || "latest").catch(() => null);
    const fixed = ref ? await signerFromDocument(context, ref) : null;
    if (fixed === "" && ref) { const held = await holdUnready(context, ref, callId); return held ?? askSigner(context); }
    const name = fixed ?? clean(input.signer_name, 30).replace(/\s+/g, " ");
    if (!name || /[/?<>\\":*|₩]/.test(name) || (fixed === null && !saidIt(name, context.said))) return { error: "the founder did not give this signer name in the chat - ask them for it" };
    const contact = clean(input.signer_contact, 120);
    let signer: Signer;
    if (/^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,24}$/.test(contact)) {
      if (!saidIt(contact, context.said)) return { error: "the founder did not give this email in the chat - ask them for it" };
      signer = { name, via: "email", contact };
    } else {
      const number = checkPhoneNumber(contact, context.said);
      if (!number.ok) return { error: number.why };
      if (!/^01[016789]/.test(number.digits)) return { error: "signature requests go to a mobile number (KakaoTalk) or an email" };
      signer = { name, via: "kakao", contact: number.digits };
    }
    const signing = await integrations.signing().catch(() => null);
    if (!signing) {
      context.emit({ type: "card", card: needCard(callId, "전자서명", "modusign") });
      context.turn?.say.push(CARD_LEAD.need);
      return { status: "needs_connection", note: "The founder has no e-signature account connected. A card that opens the connection screen is shown. Nothing was sent. Your turn ends here." };
    }
    const doc = await integrations.document(clean(input.document, 60) || "latest").catch(() => null);
    if (!doc) return { error: "no such document in the founder's 모음함 - make the document first (make_document) or ask which one" };
    // '확인 필요'가 남은 문서에는 서명 카드를 내지 않는다(16차 23 — 자체 서명 링크와 같은 문)
    const held = await holdUnready(context, doc, callId);
    if (held) return held;
    const days = Math.min(14, Math.max(1, Math.round(typeof input.days === "number" && Number.isFinite(input.days) ? input.days : 7)));
    const shown = signShown(context, doc);
    if (shown) return shown;
    const ticket = await integrations.signTicket({ id: callId, provider: signing.entry.id, artifactId: doc.artifactId, version: doc.version, title: doc.title, signer, days });
    const rows = [
      { name: "문서", value: doc.title },
      { name: "서명할 사람", value: name },
      { name: "받을 곳", value: signer.via === "kakao" ? `카카오톡 ${showNumber(signer.contact)}` : `메일 ${signer.contact}` },
      { name: "기한", value: `${days}일` },
    ];
    await showSignedDocument(context, doc, callId);
    context.emit({ type: "card", card: { kind: "outbound", id: callId, mode: "sign", title: "서명 요청", line: `${name}님께 서명을 요청할게요.`, emoji: "✍️", site: signing.entry.name, rows, verb: "서명 요청 보내기", question: "이대로 서명을 요청할까요?", ticket } });
    // 한 차례에 묻는 것 하나(14차 23) — 카드가 제 질문과 단추를 가진다. 글은 코드가 쓴다(narrated)
    return { status: "waiting_for_approval", sent: false, narrated: true, note: "Only an approval card is shown, next to a card of the document to be signed. Nothing has been sent. It is sent only when the founder taps the card button; the signed copy goes to 모음함 when everyone has signed. Do not say you sent it. Your turn ends here: write nothing." };
  },
};

/**
 * 서명 흐름에서 서명할 문서 고르기 — 2026-12-10 점검 14차 23: 이름 · 시급 · 요일 · 시작일을 받은 차례에 AI 가 문서를 만들지 않고 request_signature(latest)를 불러,
 *   예전(다른 대화)에 만든 빈 계약서에 서명 카드가 나갔다(문서 카드 없음 · 새 조건 없음).
 *   이번 말이 조건을 주었고(signTerms) 그 문서가 이 차례에 만든 것이 아니며 조건을 다 담지 않았으면 — 이번 대화의 손님 말로 그 종류 문서를 새로 만든다(make_document 와 같은 길:
 *   문서 카드 · 서명 카드 또는 필요한 한 문장). 그 밖에는 null(가리킨 문서 그대로)
 */
async function freshSignDocument(context: TalkToolContext, { whose, reply }: Which, ref: string, callId: string): Promise<(Record<string, unknown> & { sign?: unknown; artifact_id?: string }) | null> {
  const { kind, lines } = whose, integrations = context.integrations;
  if (!integrations || !context.artifacts) return null;
  // 이번 말의 조건 전부 — 숫자 · 이름에 더해 칸 표의 값(가게 이름 · 대표자 · 주소 …). 15차 23: 숫자 · 이름만 보아 사업장 칸이 빈 예전 문서를 다시 썼다
  const values = personValues(whose, saidWith(context));
  const doc = await integrations.document(ref || "latest").catch(() => null);
  if (doc && !reply && context.turn?.docs?.includes(doc.artifactId) && (whose.id || !whose.name)) return null;
  const version = doc ? await context.artifacts.store.version(context.ownerHash, doc.artifactId).catch(() => null) : null;
  const spec = version?.content.kind === "document" ? version.content.spec : null;
  const read = spec && documentKind(doc?.title ?? "")?.id === kind.id ? readFields(kind, spec) : {};
  // '맨 위 문서'가 이 대화에서 말한 사람의 것이 아니면 그 문서로 서명받지 않는다 — 앞 사람의 약속을 보여 주지도, 그 계약서에 카드를 내지도 않는다(2026-12-28 독립 대조)
  const theirs = read[signerField(kind) ?? ""] ?? "", other = !whose.id && Boolean(whose.name && theirs) && theirs !== whose.name;
  //   앞서 말했는데 이 계약서에 적힌 적이 없는 값도 이번 말과 함께 본다 — 틀렸다고 한 이름 · 새 조건이 적히지 않은 계약서로 서명 카드가 나갔다(2026-12-28 독립 대조 13차 · lib/integrations/not-written.ts)
  const left = doc && spec && !other && !reply && read[signerField(kind) ?? ""] ? (await notWritten(context, whose, { id: doc.artifactId, spec })).lines : [], agreed = agreedTo([...(context.history ?? [])].reverse().find((turn) => turn.role === "assistant")?.text, String(context.said.at(-1) ?? "")), latest = [...left, ...(agreed ? [agreed] : []), context.said.at(-1)].join("\n");
  const written = other ? {} : read, heard = heardOf(context, whose), wrote = writtenPromises(kind, written);
  // 이번 말이 준 칸 값(이름은 '토요일이 근무일이에요'처럼 잘못 읽힐 수 있어 누구 계약서인지 정한 답을 쓴다). 한 말에 두 사람의 조건('김민지는 11,500원, 이수진은 11,000원으로')이면 코드가 쓰지 않는다 — 누구 값인지 AI 가 읽는다
  const key = signerField(kind) ?? "", { [key]: _loose, ...given } = givenFields(kind, [latest]), moves = Object.fromEntries(movedFields(kind, read, String(context.said.at(-1) ?? "")).filter(({ field }) => doc && !context.turn?.rewrote?.includes(`${doc.artifactId}:${field.id}`)).map(({ field, value }) => [field.id, value])), told: Record<string, string> = { ...agreedFields(kind, agreed), ...moves, ...given, ...(read[key] && whose.signer !== read[key] ? { [key]: whose.signer } : {}) }, onPromise = !whose.mixed && promiseFields(kind).some((field) => touches(kind, field, written[field.id] ?? "", latest)), said = [...toldTerms(kind, latest, onPromise ? {} : read), ...(!reply && misnamed(whose, read[key] ?? "", latest) ? [key] : [])];
  // '월·수·금 말고 화·목으로' — 아니라고 한 값이 아직 적혀 있으면 무엇으로 바꿀지 코드가 읽지 못해도 AI 가 읽는다
  const refused = whose.mixed ? [] : refusedIn(kind, latest, read);
  said.push(...refused.map((field) => field.id), ...Object.keys(agreedFields(kind, agreed)));
  const own = kindFields(kind).filter((field) => said.includes(field.id)), both = whose.mixed && own.length > 0;
  // 적힌 값과 다른 값 — 이 대화에서 쓴 계약서(약속이 적힌 것도)의 적힌 값은 코드가 바꾸지 않는다. 빈 칸만 채운다
  //   2026-12-28 독립 대조: '한 명 더 뽑았어요. 시급 10,500원에 …'에 AI 가 앞 직원의 서명만 부르자 앞 직원 계약서의 시급 · 요일이 바뀌고 서명 카드가 나갔다
  const unlike = kindFields(kind).filter((field) => spec && field.id in written && (refused.includes(field) || (told[field.id] ? differs(field, told[field.id]!, written[field.id] ?? "", spec) : own.includes(field))));
  const stands = !reply && !other && unlike.some((field) => written[field.id]) && (wrote.length > 0 || ofThisTalk(kind, written, saidWith(context)));
  const terms = both ? [] : signAllTerms(context, values), renew = Boolean(reply) || other || (!stands && terms.length > 0 && !(spec && carriesTerms(spec, terms)));
  // 손님이 약속(4대 보험 · 특약) 이야기를 했으면 코드가 문서를 쓰지 않는다 — 뜻은 AI 가 읽어 make_document 로 넘긴다(lib/integrations/document-promises.ts). 서명 부탁보다 먼저 한 말도 본다. 한 차례에 한 번만 돌려보낸다
  //   이미 만든 계약서면 지금 적힌 약속을 함께 알려 준다 — 손님이 마지막으로 정한 것과 같으면 그대로 서명, 다르면 고친다. 손님이 그 약속을 말한 뒤 적힌 것(또는 '아직 적지 않았어요')을 이미 보았으면 다시 읽게 하지 않는다
  //   약속이 적힌 계약서면 손님이 어떤 낱말로 말했든 본다 — 이번 말에 서명 부탁 말고 다른 이야기가 있으면 그것이 약속 이야기일 수 있다(2026-12-27 독립 대조: '교통비 빼고 서명 받아 주세요')
  const open = openPromises(kind, written, heard), more = !onlySigning(whose.plain);
  const promises = promiseFields(kind).filter((field) => open.has(field.id) || (more && wrote.includes(field)));
  // 이번 말이 준 칸 값이 그 계약서에 적힌 것과 다르다('시급은 12,000원으로 바꿔서 서명 받아 주세요') — 고치라는 말인지도 AI 가 읽는다. 읽고도 그대로 서명을 부르면 지금 적힌 값을 카드 곁에 보인다
  const asked = whose.name || doc?.artifactId || kind.id, again = context.turn?.promiseAsked?.includes(asked) ?? false;
  const changed = both && doc && spec && !other ? own : doc && spec && !renew ? unlike : [];
  // 칸 이름 없이 말한 요일 · 시각('토요일도 나와요. 서명 받아 주세요') — 이 계약 이야기인지 AI 가 한 번 더 읽는다. 읽고도 서명을 부르면 지금 적힌 값을 카드 곁에 보인다(lib/sign-link/tool.ts holdPromises)
  const stray = doc && spec && !renew && !other ? strayOf(context, whose, written).filter((field) => !changed.includes(field)) : [];
  // 누구 것인지 AI 도 손님도 말하지 않았고 값이 다르다 — 그 계약서로 서명받지 않고 묻는다
  if (stands && again && !whose.sure && !left.length) return askWhich(context, "sign", whose, { id: whose.id ?? doc!.artifactId, name: whose.name }, "");
  // 바꾸라는 값이 아직 적히지 않았다 — 옛 값으로 서명 카드를 내지 않고 지금 적힌 값을 보인다. 그대로가 맞으면 '이대로 서명 받아 줘'
  if (changed.length && again) {
    await showSignedDocument(context, doc!, callId);
    askPromises(context, termsOn(kind, written, open, changed), { id: doc!.artifactId, title: doc!.title, crowd: whose.crowd });
    return { status: "needs_details", sign: "needs", note: "The founder gave a value that is not in this contract, and the document was not changed, so no signing card was shown. The service showed what the document says now. Your turn ends here: write nothing." };
  }
  if ((promises.length || changed.length || stray.length || (both && other)) && context.turn && !again) {
    (context.turn.promiseAsked ??= []).push(asked);
    const standing = termsOn(kind, written, open, [...changed, ...stray]), says = standing.split("\n").slice(0, 6).join(" / "), now = promises.some((field) => touches(kind, field, written[field.id] ?? "", latest));
    askPromises(context, standing, { id: doc && !other ? doc.artifactId : "", title: kindTitle(kind, { ...written, ...values }), crowd: whose.crowd });
    const labels = (promises.length ? promises : own).map((field) => field.label).join(" and "), ids = promises.map((field) => field.id).join(" and "), mine = doc && !other && Object.keys(written).length > 0;
    if (mine && !renew && !promises.length) return { status: "needs_fields", artifact_id: doc.artifactId, note: `The ${kind.title} says now: ${says}. The founder's latest message ${changed.length ? "gives another value for" : "mentions a day, date or time that is not in"} ${(changed.length ? changed : stray).map((field) => field.label).join(" and ")}. If they want that change, call make_document with artifact_id "${doc.artifactId}", passing everything that message changes in \`fields\`; then the signing card follows by itself. If they do not, call request_signature again. Write nothing before it.` };
    if (mine && !renew) return { status: "needs_fields", artifact_id: doc.artifactId, note: `This contract carries promises about ${labels}, and only you can read what the founder decided last. The ${kind.title} says now: ${says}. If that is not what they decided last${now ? ", or their latest message says anything about it at all" : ""}, call make_document with artifact_id "${doc.artifactId}", passing \`fields\` with \`value\` and \`said\` for ${ids}. ${now ? "Then" : "Otherwise"} call request_signature again.${more ? " If their latest message changes anything else in the contract (wage, days, dates …), pass that in `fields` too." : ""} Write nothing before it.` };
    return { status: "needs_fields", note: `The founder wrote about ${labels} in this chat, and only you can read what they decided. Call make_document now for the ${kind.title}, passing \`fields\` with every value they gave ${ids ? ` and, for ${ids}, \`value\` and \`said\` (leave it out if they only asked or have not decided)` : ` for ${whose.name}`}. The signing card follows by itself.${mine && wrote.length ? ` The ${kind.title} made before says: ${says}. If this is the same person's contract, pass artifact_id "${doc.artifactId}" so these stay unless the founder changed them.` : ""} Write nothing before it.` };
  }
  if (other && !signFlowKind(context.said)) return noContract(context, whose);
  if (renew) {
    // 문서 제목은 코드가 칸 표의 서명할 사람 칸으로('근로계약서 (김민지)' — 16차 23: 대표자 이름 '박서연'이 제목에 · 17차 23: 서명할 사람이 제목에서 잘린 '민지네커')
    const brief = [`${kind.title} — 손님이 이 대화에서 준 조건 그대로:`, ...lines].join(" ");
    // 같은 사람의 약속이 적힌 계약서면 그 문서의 새 판으로 — 새로 쓰면 적힌 약속이 말없이 사라진다
    const made = await makeSignDocument(context, { title: kindTitle(kind, values), brief, whose, values, artifactId: reply === "fix" ? whose.id : other || reply ? null : doc && wrote.length ? doc.artifactId : keepsPromises(whose, saidWith(context)) }, callId);
    // 그 사람 계약서를 만들지 못했으면 남의 계약서로 넘어가지 않는다
    return made && made.status === "made" ? made : other ? noContract(context, whose) : null;
  }
  // 그 종류 문서인데 서명에 꼭 필요한 칸이 '확인 필요'로 남았으면 서명 카드 대신 그 칸을 묻는 한 문장(빈 칸이 있는 계약서에 서명을 받지 않는다 — make_document 뒤와 같은 규칙).
  // 묻는 그 문서 카드도 같은 차례에(15차 23: 문서를 볼 수 없었다)
  if (doc && spec && documentKind(doc.title)?.id === kind.id && owedBlanks(context, kind, spec)) {
    await showSignedDocument(context, doc, callId);
    return { status: "needs_details", sign: "needs", note: "The document still has blank fields. The service showed it and asked the founder for them. Your turn ends here: write nothing." };
  }
  return null;
}

export const INTEGRATION_TOOLS: TalkTool[] = [SEND_TEXT_TOOL, REQUEST_SIGNATURE_TOOL];
