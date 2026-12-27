import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { isDocFormat } from "./document";
import type { ImageShape } from "./image";
import { makeDocument, makeImage, makeMiniapp, type ArtifactDeps, type MakeFailure, type MakeResult } from "./service";
import { SIGN_NEEDS, signAfterDocument, signFlowKind } from "../integrations/sign-follow";
import { DOCUMENT_ASK_KINDS, documentKind, type DocumentAskKind } from "../integrations/document-asks";
import { applyFields, changedMoney, documentFieldValues, fieldsSchema, kindFields, kindTemplate, kindTitle, readFields, signerField, templateDoc, type DocField, type FieldNotes } from "../integrations/document-fields";
import { fieldsOn, maybeAbout, movedFields, openPromises, promiseFields, promiseLine, readPromises, withPromises, type PromiseRead } from "../integrations/document-promises";
import { answerAsked, askPromises, showPromises } from "../sign-link/tool";
import { agreedFields, agreedTo, fullName, heardOf, keepsPromises, offersIn, personValues, saidSince, saidWith, type Whose } from "../integrations/contract-person";
import { declines } from "../integrations/not-written";
import { otherValue } from "../integrations/value-match";
import { whichContract } from "../integrations/which-contract";
import { isArtifactId } from "./store";
import { DOC_FORMAT_INFO, DOC_FORMATS, type DocSpec, type MadeKind, type TalkArtifactCard } from "./types";

/** 칸 표가 있는 문서 종류(근로계약서 …) — make_document 의 fields 입력 */
const FIELD_KINDS = DOCUMENT_ASK_KINDS.filter((kind) => kindFields(kind).length);

/*
 * 자율 채팅의 결과물 도구 — 만들기 시트의 세 줄(참고 앱 실측 2-6: 문서 · 이미지 · 미니앱)을 말로 시킬 때.
 *   make_document  PPT · 워드 · 엑셀 · PDF 중 하나 — 내용은 따로 쓰고(lib/artifacts/author.ts) 파일은 내려받을 때 서버가 그린다(lib/artifacts/document-render.ts)
 *   make_image     그림 한 장 — 엔진 연결부(lib/artifacts/image.ts). 실제 그림 AI 가 없으면 '준비 중'
 *   make_miniapp   작은 앱 · 대시보드(HTML) — 가둔 틀에서만 돈다(lib/artifacts/miniapp.ts)
 *   list_artifacts 만든 것 목록 — 고칠 때 번호(artifact_id)를 찾는다
 * 고치면 같은 번호의 새 판이 생긴다(옛 판은 남는다). 모두 보관함에 쌓인다.
 * 문: context.artifacts 가 있을 때만 AI 에게 준다 — 스위치(TALK_ARTIFACTS_ENABLED) + 운영자(lib/artifacts/server.ts). 없으면 지침에만 있고 부를 수 없다.
 * 카드: 만들었을 때만 하나(kind "artifact"). 미니앱 카드는 참고 앱 실측 12-1-f 대로 그린다(app/plan/talk/ArtifactCard.tsx). 문서 카드 = 구현(대입: 미니앱 카드 알약) · 그림 카드 = 구현(대입: 12-11 캡처 그림) — 그림 보기는 12-11-b.
 * 규칙 시험: scripts/artifacts.test.ts
 */
export type TalkArtifacts = ArtifactDeps;

/** 카드 한 줄의 목적어(받침에 맞춘 조사까지) */
const WHAT: Record<MadeKind, string> = { document: "문서를", image: "그림을", miniapp: "미니앱을" };
const off = { error: "making documents, images and mini apps is not available for this account right now - say 오늘창업 is preparing it (\"준비하고 있어요\")" };
const FAIL: Record<MakeFailure["code"], string> = {
  not_found: "that artifact_id is not one of this founder's artifacts of this kind - call list_artifacts to find the right one, or omit artifact_id to make a new one",
  author_failed: "could not make it right now - say so in one short line and offer to try again",
  invalid: "what was made did not pass the checks - nothing was saved; say you could not make it and offer to try again with a simpler request",
  full: "the founder's storage is full - nothing was saved; say so and suggest deleting old items in 모음함",
  store_failed: "could not save it right now - nothing was saved; say so in one short line",
  unchanged: `nothing in it changed, so nothing was saved - never say it was changed. For a ${FIELD_KINDS.map((kind) => kind.title).join(", ")}, only values the founder wrote go in: if the founder did write it, call again with \`fields\` (for insurance and extra: \`value\` and the founder's exact sentences in \`said\`); if not, tell them in one or two short lines what to write for the part they asked about (for example "4대보험은 가입", "가게 주소는 서울 마포구 …", "특약은 …")`,
  engine_off: "image making is not connected yet - say 오늘창업 is preparing it (\"준비하고 있어요\")",
};

/**
 * 주제 없이 '미니앱 만들어 줘'만 왔을 때(보관함 만들기 시트 '미니앱' 줄이 저절로 보내는 말 — 참고 앱 실측 12-8): 만들지 않고 말풍선 세 개로 답하고 멈춘다.
 *   ① 앱 안에서 열리고 기록도 남는 작은 앱을 만들어 준다(전에 만든 것이 있으면 그것을 예로) ② '예를 들면' + 번호 목록 3개(사업 · 대화에 맞춘 예) ③ 원하는 주제 · 기능을 묻는다. 카드 · 보기 없음.
 * 말풍선은 빈 줄로 갈린다(lib/talk/bubbles.ts — 번호 목록 문단은 앞 문단에 붙는다)
 */
/** 주제 없는 문서 · 그림 부탁 — 대입: 미니앱의 실측 답(12-8 말풍선 3개 · 예를 들면 + 번호 3 · 주제를 물음)과 같은 꼴(만들기 시트 문서 · 이미지 줄도 바로 보내지므로) */
export const noTopic = (what: string, ask: string, example: string) => `If the founder only asks for ${what} without saying what it is about (for example just "${ask}"), do not call it yet: answer in exactly three short paragraphs separated by blank lines - first, what kind of ${what} you can make here; second, "예를 들면" followed by a numbered list of three examples that fit their business and this chat (like ${example}); third, ask what it should be about. Offer no reply options in that turn.`;
export const MINIAPP_NO_TOPIC = "If the founder only says they want a mini app without saying what it is for (for example just \"미니앱 만들어 줘\"), do not call it yet: answer in exactly three short paragraphs separated by blank lines - first, that you can make a small app that opens inside 오늘창업 and keeps its records (if one was made before, name it as an example); second, \"예를 들면\" followed by a numbered list of three examples that fit their business and this chat; third, ask what topic and features they want. Offer no reply options in that turn.";

export function artifactCard(id: string, result: Extract<MakeResult, { ok: true }>): TalkArtifactCard {
  const { summary, version } = result;
  // 만들기 도구의 결과만 여기로 온다(문서 · 그림 · 미니앱 — 묶음 · 캡처는 lib/artifacts/archive.ts 가 따로 넣는다)
  const kind = summary.kind as MadeKind;
  const what = WHAT[kind];
  const format = summary.format ?? undefined;
  const line = result.created ? `${format ? `${DOC_FORMAT_INFO[format].label} ` : ""}${what} 만들었어요.` : `${version.version}번째 판으로 고쳤어요.`;
  return { kind: "artifact", id, artifactId: summary.id, what: kind, title: summary.title, line, version: version.version, ...(format ? { format } : {}), ...(summary.icon ? { icon: summary.icon } : {}), ...(Date.parse(summary.updatedAt) ? { at: Date.parse(summary.updatedAt) } : {}) };
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const idOf = (value: unknown) => (isArtifactId(value) ? value : null);

async function finish(context: TalkToolContext, callId: string, result: MakeResult) {
  if (!result.ok) return { error: FAIL[result.code], ...(result.why ? { detail: result.why } : {}) };
  const made = artifactCard(callId, result);
  // 서명을 받을 수 있는 서명 흐름에서 만든 그 종류 문서 — 카드 한 줄은 '서명할 문서예요.'(서명 카드 · 빈 칸을 묻는 한 문장과 같은 차례 · 15차 23). 서명을 못 하면 '만들었어요' 그대로
  const flowKind = signFlowKind(context.said);
  const signDoc = Boolean(context.integrations) && result.summary.kind === "document" && flowKind !== null && documentKind(result.summary.title)?.id === flowKind.id;
  const card = signDoc ? { ...made, line: SIGN_NEEDS.doc } : made;
  context.emit({ type: "card", card });
  context.turn?.say.push(card.line);
  // 이 차례에 카드로 보인 문서 — 서명 카드는 늘 서명할 문서 카드와 같은 차례에(lib/sign-link/tool.ts · 14차 23)
  if (context.turn && result.summary.kind === "document") (context.turn.docs ??= []).push(result.summary.id);
  // 서명 흐름에서 만든 문서면 같은 차례에 서명 카드 또는 무엇이 더 필요한지 한 문장(2026-12-10 점검 13차 23 — lib/integrations/sign-follow.ts)
  const content = result.version.content;
  const sign = result.summary.kind === "document" ? await signAfterDocument(context, { artifactId: result.summary.id, title: result.summary.title, spec: content.kind === "document" ? content.spec : null }, callId) : null;
  const next = sign === "model" ? "Now, in this same turn, call request_signature with document \"latest\" and the signer the founder named." : sign ? "The service has shown what comes next for the signature (the signing card or the one thing still needed). Your turn ends here: write nothing more." : "Tell the founder in one short line; do not describe the code or the file contents. Your turn ends here.";
  // 서명 카드 · 필요한 한 문장을 코드가 낸 차례 — 글도 코드가 쓴다(narrated: AI 가 앞서 쓴 '서명 링크를 준비할게요' 같은 글은 엔진이 거둔다 · 14차 23 한 차례에 묻는 것 하나)
  return { status: "made", artifact_id: result.summary.id, kind: result.summary.kind, title: result.summary.title, version: result.version.version, created: result.created, ...(sign ? { sign } : {}), ...(sign === "card" || sign === "needs" ? { narrated: true } : {}), note: `It is saved in 모음함 and shown as a card. ${next}` };
}
/**
 * 서명 흐름에서 이번 대화의 조건으로 문서를 새로 만든다 — request_signature 가 맨 위 문서가 이번 조건을 담지 않았다고 볼 때(lib/integrations/tools.ts · 2026-12-10 점검 14차 23).
 * make_document 와 같은 길(문서 카드 · 서명 카드 또는 필요한 한 문장 — finish → signAfterDocument). 결과물 저장소가 없으면 null
 */
export async function makeSignDocument(context: TalkToolContext, input: { title: string; brief: string; whose: Whose; values: Record<string, string>; /** 같은 사람의 약속이 적힌 계약서면 그 문서의 새 판으로 — 새로 쓰면 적힌 약속이 사라진다 */ artifactId?: string | null }, callId: string): Promise<Record<string, unknown> | null> {
  const deps = context.artifacts;
  if (!deps) return null;
  const title = text(input.title, 80);
  const contract = contractBuild(context, input.whose, input.values, title);
  const result = await makeDocument(deps, { ownerHash: context.ownerHash, planId: context.planId, title, brief: withFields(text(input.brief, 2400), input.whose.kind, input.values), artifactId: input.artifactId ?? null, format: "docx", ...contract.make });
  contract.tell(result, input.artifactId);
  return finish(context, `${callId}-doc`.slice(-120), result) as Promise<Record<string, unknown>>;
}
/**
 * 문서 틀이 있는 종류(근로계약서)면 코드가 칸 값으로 문서를 쓴다 — 작성자(AI)를 부르지 않는다. 고칠 때는 예전 판의 칸 값 위에 이번 대화의 값.
 * 2026-12-10 점검 16차 23: 작성자가 쓴 계약서에 칸 표로 알아볼 수 없는 '확인 필요'가 여덟 군데 남아 그대로 서명 카드가 나갔다(lib/integrations/document-fields.ts templateDoc)
 */
type ContractMake = { fill: (spec: DocSpec) => DocSpec; name: (spec: DocSpec) => string; build?: (previous: DocSpec | undefined, sameDay?: boolean) => DocSpec | null };
function contractBuild(context: TalkToolContext, whose: Whose, values: Record<string, string>, title: string, fromAi?: unknown, notes?: FieldNotes): { make: ContractMake; tell: (result: MakeResult, artifactId?: string | null) => void } {
  const now = typeof context.now === "function" ? context.now() : new Date(), kind = whose.kind;
  // 약속 칸(4대 보험 · 그 밖의 약속)은 AI 가 읽고 코드가 근거만 본다 — 근거는 이 대화의 손님 말 전부에서(lib/integrations/document-promises.ts)
  const promises: PromiseRead = readPromises(kind, fromAi, context.said, whose.theirs, (context.history ?? []).filter((turn) => turn.role === "assistant").map((turn) => turn.text));
  let before: Record<string, string> | null = null;
  // sameDay: 코드가 정하는 칸(체결일)은 앞 판에 적힌 날 그대로 — 고친 것이 있는지 저장된 글과 견줄 때(lib/artifacts/service.ts makeDocument). 손님이 체결일을 말했으면 그 말
  const dated = kindFields(kind).filter((field) => field.derive).map((field) => field.id);
  const filled = (previous: DocSpec | undefined, sameDay?: boolean) => { if (previous) before = readFields(kind, previous); return withPromises(kind, { ...readFields(kind, previous, sameDay ? dated : []), ...values }, promises); };
  return {
    make: {
      fill: (spec) => applyFields(spec, kind, { ...values, ...promises.read }), name: (spec) => kindTitle(kind, readFields(kind, spec)),
      ...(kindTemplate(kind) ? { build: (previous, sameDay) => templateDoc(kind, filled(previous, sameDay), title, now) } : {}),
    },
    // 적은 약속을 답 끝에 그대로 — 잘못 읽었으면 손님이 서명 전에 바로잡는다
    // 고친 것이 없어 저장하지 않았을 때도(unchanged) — 넘긴 약속을 코드가 버렸으면 손님이 안다
    tell: (result, artifactId) => {
      const same = !result.ok && result.code === "unchanged" ? before : null, id = result.ok ? result.summary.id : artifactId, signing = Boolean(signFlowKind(context.said));
      const now = same ?? (result.ok && result.version.content.kind === "document" ? readFields(kind, result.version.content.spec) : null);
      if (!now || !context.turn) return;
      if (id) (context.turn.promiseRead ??= []).push(...Object.keys(promises.read).map((field) => `${id}:${field}`));
      if (id && !same) (context.turn.promiseCleared ??= []).push(...promiseFields(kind).filter((field) => field.id in promises.unsure && before?.[field.id] && !now[field.id]).map((field) => `${id}:${field.id}`));
      const doc = { id: id ?? "", title: result.ok ? result.summary.title : kindTitle(kind, now), crowd: whose.crowd }, open = openPromises(kind, now, heardOf(context, whose));
      // 조각으로 근거를 본 값은 무엇을 적었는지 보이고, 근거를 찾지 못한 값은 고치지 못했다고 알린다 — 말없이 버리지 않는다(2026-12-28 · lib/integrations/value-match.ts)
      const old = same ?? before, latest = String(context.said.at(-1) ?? ""), turn = context.turn, all = kindFields(kind).filter((field) => !field.ask_ai);
      const unfit = old && id && notes ? all.filter((field) => notes.unfit[field.id] && now[field.id] === old[field.id] && otherValue(field, notes.unfit[field.id]!, now[field.id] ?? "", latest) && maybeAbout(kind, field, latest, notes.stale?.includes(field.id)) && !(field.shape === "money" && changedMoney(kind, old, latest))).map((field) => ({ field, value: notes.unfit[field.id]! })) : [];
      if (id && old) (turn.rewrote ??= []).push(...all.filter((field) => now[field.id] !== old[field.id]).map((field) => `${id}:${field.id}`));
      if (id) turn.unfit = [...(turn.unfit ?? []).filter((item) => item.id !== id || (!unfit.some(({ field }) => field.id === item.field) && (now[item.field] ?? "") === item.was)), ...unfit.map(({ field, value }) => ({ id, field: field.id, value, was: now[field.id] ?? "" }))];
      const line = fieldsOn(promiseLine(kind, now, old, promises, open, signing), now, same ? [] : all.filter((field) => notes?.composed.includes(field.id) && (old ? now[field.id] !== old[field.id] : field.shape === "date" && now[field.id])), unfit);
      // 서명 흐름에서 이번 말이 약속을 짚었는데 고친 것이 없다 — '바꿔서 준비했어요' 같은 AI 글 대신 지금 적힌 약속이 답이다(AI 가 다시 고치거나 서명을 부르면 거둔다)
      if (same && (unfit.length || (signing && [...open.values()].some(Boolean)))) return askPromises(context, line, { ...doc, plain: !signing });
      // 새로 쓴 계약서에 손님이 꺼낸 약속이 빠졌으면 서명 카드보다 '아직 적지 않았어요'가 먼저다('조건은 똑같아요' — 앞 직원의 약속은 저절로 옮기지 않는다)
      if (id && !before && !whose.mixed) (context.turn.promiseCleared ??= []).push(...promiseFields(kind).filter((field) => open.has(field.id) && !now[field.id]).map((field) => `${id}:${field.id}`));
      answerAsked(context, doc);
      showPromises(context, line, doc);
    },
  };
}
/*
 * 칸 표가 있는 문서 종류(근로계약서 …)의 칸 값 — AI 가 넘긴 fields(손님이 말한 값만) 위에 빈 칸은 손님 말에서 코드가 찾은 값(lib/integrations/document-fields.ts).
 * 2026-12-10 점검 15차 23: 손님이 준 가게 이름 · 대표자 · 주소가 문서에 '확인 필요'로 남았다. 손님 말은 그 사람 이야기만(lib/integrations/contract-person.ts)
 */
const fieldValues = (whose: Whose, fromAi: unknown, context: TalkToolContext, notes?: FieldNotes): Record<string, string> => {
  const said = context.said, whole = saidWith(context), agreed = whole.slice(0, whole.length - said.length);
  // AI 가 넘긴 값은 이 대화에서 그 사람을 두고 한 말 어디에든 있으면 받는다 — 서명 이야기로 몇 마디 지난 뒤 '고쳐 주세요'라고 하자 앞서 말한 시급을 받지 않았다
  const values = documentFieldValues(whose.kind, [...agreed, ...said.filter((line) => !whose.others.has(line) && !whose.lines.includes(line)), ...whose.lines], fromAi, personValues(whose, whole, true), whose.written, notes), signer = signerField(whose.kind) ?? "";
  return values[signer] ? { ...values, [signer]: fullName(whose, values[signer]!) } : values;
};
/** 작성자에게 넘기는 부탁 글 끝에 칸 값 한 줄(작성자가 그 칸에 쓰게 — 코드가 다시 넣고 본다) */
function withFields(brief: string, kind: DocumentAskKind, values: Record<string, string>): string {
  const rows = kindFields(kind).filter((field) => values[field.id]).map((field) => `${field.label}: ${values[field.id]}`);
  return rows.length ? `${brief}\n[칸] ${rows.join(" / ")}`.slice(0, 2400) : brief;
}
/** 만들었으면 차례를 닫는다 — 서명 흐름에서 업체 서명(받을 곳이 더 필요)이면 AI 가 같은 차례에 request_signature 를 부르도록 닫지 않는다 */
const made = (result: unknown) => { const { status, sign } = (result ?? {}) as { status?: unknown; sign?: unknown }; return (status === "made" && sign !== "model") || status === "needs_details"; };
const COMMON = {
  title: { type: "string", description: "Short Korean name for it (2-30 characters), e.g. 매출 장부 · 가게 홍보 포스터 · 3월 행사 안내." },
  request: { type: "string", description: "What the founder asked for, in their words plus details you agreed on (one to five sentences). For an edit, only the change." },
  artifact_id: { type: "string", description: "Only when changing something already made: its id from list_artifacts or an earlier result. A new version is saved; the old one stays." },
} as const;
const PREPARING = "if this tool is not in your tool list this turn, say 오늘창업 is preparing it (\"준비하고 있어요\")";

export const ARTIFACT_TOOLS: TalkTool[] = [
  {
    name: "make_document", status: "ready", activity: STATUS_WORDS.command, ends: made,
    when: `the founder asks for a document file - a PPT, Word, Excel or PDF (for example 메뉴판 PDF, 행사 안내 PPT, 매출 정리 엑셀), or a change to one already made; ${PREPARING}. ${noTopic("a document", "문서 만들어 줘", "메뉴판 PDF")}`,
    description: `Make a document file and save it in 모음함 (a card appears). Pass \`title\`, \`format\` (pptx, docx, xlsx or pdf - pick from what the founder said; PPT=pptx, 워드=docx, 엑셀=xlsx) and \`request\`. To change one already made, also pass \`artifact_id\`: a new version is saved and the old one stays. The content is written separately from your request using only what the founder said; unknown values are left as 확인 필요. The writer cannot open pages you looked up: put every looked-up value into \`request\` together with where it came from and its date. For a ${FIELD_KINDS.map((kind) => kind.title).join(", ")}, also pass \`fields\` with every value the founder gave in this chat (${FIELD_KINDS.flatMap((kind) => kindFields(kind).filter((field) => field.required).map((field) => field.id)).join(", ")}). If one is already made, always say which: its \`artifact_id\` when the founder changes it (a corrected name too), or \`artifact_id\` "new" when it is for another person.`,
    input_schema: { type: "object", properties: { ...COMMON, format: { type: "string", enum: [...DOC_FORMATS] }, fields: fieldsSchema(FIELD_KINDS) }, required: ["title", "format", "request"] },
    available: (context) => Boolean(context.artifacts),
    async run(context, input, callId) {
      const deps = context.artifacts;
      if (!deps) return off;
      if (!isDocFormat(input.format)) return { error: "format must be pptx, docx, xlsx or pdf" };
      const title = text(input.title, 80), brief = text(input.request, 2400);
      // 칸 표가 있는 종류(근로계약서 …)면 손님이 준 값을 칸에 넣는다 — AI 가 넘긴 값 위에 빈 칸은 손님 말에서(15차 23).
      // 제목도 코드가 다 쓴 문서의 칸 값으로('근로계약서 (김민지)' — AI 가 지은 '민지네커피 근로계약서'가 서명할 사람 '민지네커'가 되었다 · 17차 23)
      const kind = documentKind(title);
      const id = idOf(input.artifact_id), fields = input.fields && typeof input.fields === "object" ? input.fields as Record<string, unknown> : {};
      // 누구의 계약서인지는 한 곳에서 정한다 — 값도 그 사람 이야기에서만, 번호 없이 다시 쓴 것도 그 사람의 약속이 적힌 계약서면 그 문서의 새 판으로
      // 이미 있는 계약서를 고치는 말인지 새로 쓰는 말인지 모르면 쓰지 않는다 — AI 에게 한 번, 그래도 모르면 손님에게 묻는다(lib/integrations/which-contract.ts)
      const which = kind && kindFields(kind).length ? await whichContract(context, kind, { signer: fields[signerField(kind) ?? ""], label: title, id, fresh: input.artifact_id === "new" }, "make") : null;
      if (which?.stop) return which.stop;
      const whose = which?.whose ?? null;
      const asked = [...(context.history ?? [])].reverse().find((item) => item.role === "assistant")?.text ?? "", notes: FieldNotes = { offered: kind ? agreedFields(kind, offersIn(asked).join("\n")) : {}, ...(kind && whose && (!whose.crowd || !whose.name || asked.includes(whose.name)) ? { agreed: agreedFields(kind, agreedTo(asked, String(context.said.at(-1) ?? ""))), declined: declines(String(context.said.at(-1) ?? "")) } : {}), own: context.said, ...(whose ? { since: (field: DocField, old: string, value: string) => saidSince(context, whose, field, old, value) } : {}), composed: [], unfit: {}, at: typeof context.now === "function" ? context.now() : new Date() }, values = whose ? fieldValues(whose, fields, context, notes) : null, target = !whose ? id : id || which?.reply === "fix" ? whose.id : keepsPromises(whose, saidWith(context));
      const contract = whose && values ? contractBuild(context, whose, values, title, fields, notes) : null;
      const result = await makeDocument(deps, { ownerHash: context.ownerHash, planId: context.planId, title, brief: kind && values ? withFields(brief, kind, values) : brief, artifactId: target, format: input.format, ...(contract?.make ?? {}) });
      contract?.tell(result, target);
      if (result.ok && result.remind && context.turn) (context.turn.tail ??= []).push(result.remind);
      // 올리고 내리는 폭만 넘겨 아무것도 바뀌지 않았으면 적힌 값에서 셈한 금액을 알려 준다
      const sums = whose && !result.ok && result.code === "unchanged" ? changedMoney(kind, whose.written, String(context.said.at(-1) ?? "")) : "";
      // 한 조각만 넘겼거나('7시까지') 근거를 찾지 못했다 — 지금 적힌 값과 함께, 바뀐 뒤의 값 전체를 다시 넘기게
      const whole = whose && !result.ok && result.code === "unchanged" ? kindFields(kind).filter((field) => notes.unfit[field.id] && whose.written[field.id] && field.shape !== "money" && (!notes.stale?.includes(field.id) || maybeAbout(kind, field, String(context.said.at(-1) ?? ""), true))).map((field) => `${field.label} says now "${whose.written[field.id]}" - pass the whole value as it should read after the change, using only what the founder wrote`) : [];
      const moves = whose && !result.ok && result.code === "unchanged" ? movedFields(kind, whose.written, String(context.said.at(-1) ?? "")).map(({ field, value }) => `${field.label} is ${whose.written[field.id]} now, so it becomes ${value}`).join("; ") : "";
      const why = [...(moves ? [`if the founder asked to move it: ${moves} - pass that value`] : []), ...(sums ? [`if the founder asked to raise or lower it: ${sums} - pass that value`] : []), ...whole].join("; ");
      return finish(context, callId, why && !result.ok ? { ...result, why } : result);
    },
  },
  {
    name: "make_image", status: "ready", activity: STATUS_WORDS.command, ends: made,
    when: `the founder asks for a picture - a poster, thumbnail, menu image or SNS image - or a change to one already made; ${PREPARING}. ${noTopic("a picture", "이미지 만들어 줘", "개업 포스터")}`,
    description: "Draw one image and save it in 모음함 (a card appears). Pass `title`, `request` (what to draw: subject, words on it, style, colors) and `shape` (square for SNS posts, portrait for posters, landscape for banners). To change one already made, also pass `artifact_id`: a new version is saved and the old one stays.",
    input_schema: { type: "object", properties: { ...COMMON, shape: { type: "string", enum: ["square", "portrait", "landscape"] } }, required: ["title", "request"] },
    available: (context) => Boolean(context.artifacts),
    async run(context, input, callId) {
      const deps = context.artifacts;
      if (!deps) return off;
      const shape: ImageShape = input.shape === "portrait" || input.shape === "landscape" ? input.shape : "square";
      return finish(context, callId, await makeImage(deps, { ownerHash: context.ownerHash, planId: context.planId, title: text(input.title, 80), brief: text(input.request, 2400), artifactId: idOf(input.artifact_id), shape }));
    },
  },
  {
    name: "make_miniapp", status: "ready", activity: STATUS_WORDS.command, ends: made,
    when: `the founder asks for a small app or dashboard they can use (for example 매출 장부, 예약표, 재고 관리, 할 일 목록, 매출 대시보드), or a change to one already made; ${PREPARING}. ${MINIAPP_NO_TOPIC}`,
    description: "Make a small web app or dashboard and save it in 모음함 (a card appears; it opens full screen). It runs locked in a frame on the founder's phone: no internet, its data is saved for the founder. Pass `title`, `emoji` and `request` (what it should do, what to enter and see). To change one already made, also pass `artifact_id`: a new version is saved, the old one stays, and the saved data is kept.",
    input_schema: { type: "object", properties: { ...COMMON, emoji: { type: "string", description: "One emoji that stands for it - shown as its icon on the card (for example 📒 for a sales book, 📅 for a booking sheet)." } }, required: ["title", "request", "emoji"] },
    available: (context) => Boolean(context.artifacts),
    async run(context, input, callId) {
      const deps = context.artifacts;
      if (!deps) return off;
      return finish(context, callId, await makeMiniapp(deps, { ownerHash: context.ownerHash, planId: context.planId, title: text(input.title, 80), brief: text(input.request, 2400), artifactId: idOf(input.artifact_id), icon: input.emoji }));
    },
  },
  {
    name: "list_artifacts", status: "ready", activity: STATUS_WORDS.command,
    // 조회 도구 — 만든 것 목록은 AI 만 안다('찾아볼게요.'만 남기고 닫지 않는다 · lib/talk/engine.ts unseen)
    informs: true,
    when: "the founder wants to change or find a document, image or mini app made before and you need its artifact_id",
    description: "List what was made for this founder (newest first, up to 20): id, kind, title, current version and file format.",
    input_schema: { type: "object", properties: {} },
    available: (context) => Boolean(context.artifacts),
    async run(context) {
      const deps = context.artifacts;
      if (!deps) return off;
      const items = await deps.store.list(context.ownerHash).catch(() => null);
      if (!items) return { error: "could not read 모음함 right now" };
      return { items: items.slice(0, 20).map((item) => ({ artifact_id: item.id, kind: item.kind, title: item.title, version: item.version, ...(item.format ? { format: item.format } : {}) })) };
    },
  },
];
