import { STATUS_WORDS } from "../agent/status-words";
import { businessCheckFromEnv } from "../business-check/config";
import { businessNumberValid, cleanBusinessNumber, formatBusinessNumber } from "../business-check/number";
import { businessStatusLine, type BusinessCheckPort } from "../business-check/port";
import { documentsCard } from "../talk/documents";
import type { TalkTool } from "../talk/tools";
import { requirementsCard } from "./card";
import { settleFit, withFit } from "./fit";
import { loadBusiness } from "../talk/business";
import { findRequirement, requirementBoard, requirementIds, requirementMenu, requirements } from "./requirements";

/*
 * 대화 도구 둘 — lib/talk/tools.ts 의 표에는 `...DOCUMENT_TOOLS` 한 줄만 들어간다(여럿이 같이 고치는 파일이라).
 *   document_checklist      읽기 도구(승인 카드 없음). "○○ 하려면 뭐가 필요해?" → 서류 표(lib/documents/requirements.ts)에서 그 일의 체크리스트 카드.
 *                           일 고르기는 AI 가 — 일 id 목록은 표에서 만들어 설명에 넣는다(손으로 두 번 적지 않는다). 표에 없는 일이면 카드 없이 '표에 없는 일' 결과
 *                           (AI 가 서류를 지어내지 않게 결과에 그렇게 적는다). 판은 서류 카드 저장소(context.documents — 로그인한 계정)에 둔다
 *                           조건 붙은 서류(표의 condition)는 손님 말로 해당 여부가 정해졌으면 AI 가 fit 으로 넘긴다(근거 구절이 손님 말 · 저장된 사업 사실에 있어야 받는다 —
 *                           lib/documents/fit.ts). 해당 없음은 카드에서 빼고 이름만 한 줄, 모르면 '해당할 때만' 묶음(사장님 2026-12-15 · 규칙 시험 scripts/rule-doc-optional.test.ts)
 *   check_business_number  국세청 사업자등록 상태조회(lib/business-check). 스위치 + 열쇠가 있을 때만 AI 에게 간다. 번호는 손님이 이 대화에서 말한 것 · 검증 숫자가 맞는 것만
 * 규칙 시험: scripts/documents-requirements.test.ts
 */
/** fit 에 쓸 서류 id — 조건 붙은 서류만, 일마다(표에서 만든다) */
const fitMenu = () => requirements().flatMap((row) => { const ids = row.documents.filter((doc) => doc.condition).map((doc) => doc.id); return ids.length ? [`${row.id}: ${ids.join(", ")}`] : []; }).join("; ");

export const NOT_IN_TABLE_SAY = "그 일은 아직 서류 표에 없어요.";

export const documentChecklistTool: TalkTool = {
  name: "document_checklist", status: "ready", activity: STATUS_WORDS.command,
  available: (context) => Boolean(context.documents),
  when: "the founder asks what documents (서류) are needed for a business task - 사업자등록, 통신판매업 신고, 상가 임대차 계약, 확정일자, 직원 채용, 정책자금, 영업신고 and the like (\"○○ 하려면 뭐가 필요해?\")",
  get description() {
    return `Show the official checklist card for one task from 오늘창업's documents table (each document with where to get it, an official link, '있어요' and file upload). Pick \`task\` from this list: ${requirementMenu()}. If the task the founder asks about is not in the list, pass task "other" with \`asked\` = their words: the result says it is not in the table - then say so in one short sentence and do not list documents from memory. Never add, remove or rename documents yourself; the card is the answer, so after it say at most one short line.
Some documents are needed only in some cases (only_if in the result: renting the place, partners, a licensed trade, filing through an agent ...). If anything the founder said earlier in this conversation or in their saved business already settles whether such a case is theirs, pass it in \`fit\`: one item per document with its \`id\` (the document ids of that task in 오늘창업's table: ${fitMenu()}), \`applies\` true or false, and \`quote\` - the founder's exact words that settle it. Never guess: without such words, leave that document out of fit. Documents that do not apply are left off the card (their names stay in one small line); unsettled ones are shown apart as '해당할 때만' so a beginner does not think they need all of them.`;
  },
  get input_schema() {
    return { type: "object", properties: {
      task: { type: "string", enum: [...requirementIds(), "other"] }, asked: { type: "string", description: "The founder's words when task is other." },
      fit: { type: "array", description: "Only for documents that apply only in some cases, and only when the founder's own words settle it.", items: { type: "object", properties: { id: { type: "string" }, applies: { type: "boolean" }, quote: { type: "string", description: "The founder's exact words that settle it." } }, required: ["id", "applies", "quote"] } },
    }, required: ["task"] };
  },
  async run(context, input, callId) {
    const documents = context.documents;
    if (!documents) return { error: "not available right now" };
    const row = findRequirement(input.task);
    if (!row) {
      context.turn?.say.push(NOT_IN_TABLE_SAY);
      return { found: false, status: "not_in_table", note: "This task is not in 오늘창업's documents table. Tell the founder it is not in the table yet. Do not list documents, offices or links from memory." };
    }
    // 근거는 손님 말 — 이 대화에서 한 말 + 저장된 사업의 손님이 말한 사실(서비스가 짐작한 값은 넣지 않는다)
    const known = await loadBusiness(context.store, context.ownerHash, context.planId).catch(() => null);
    // 저장된 사실은 값만(칸 이름은 서비스가 쓴 글이라 근거가 아니다)
    const evidence = [...context.said, ...(known?.business.known.map((fact) => fact.value) ?? [])];
    const settled = settleFit(row, input.fit, evidence);
    const board = withFit(requirementBoard(row, documents.deps.newId(), documents.deps.now()), settled.fit);
    if (!(await documents.deps.store.saveBoard(context.ownerHash, board, null))) return { error: "could not save the checklist - call again" };
    const card = requirementsCard(board, row);
    context.emit({ type: "card", card: documentsCard(callId, card) });
    context.turn?.say.push(`${row.name}에 필요한 서류예요.`);
    return {
      found: true, task: row.id, board: board.id, when: row.when,
      documents: row.documents.map((doc) => ({ id: doc.id, name: doc.name, who: doc.who, where: doc.where.name, ...(doc.condition ? { only_if: doc.condition } : {}), ...(settled.fit[doc.id] ? { applies: settled.fit[doc.id] === "yes" } : {}) })),
      ...(row.notes.length ? { notes: row.notes } : {}),
      ...(card.skipped?.length ? { skipped: card.skipped } : {}),
      ...(settled.rejected.length ? { not_settled: settled.rejected } : {}),
      only_if_unknown: card.rows.filter((cardRow) => cardRow.optional).map((cardRow) => cardRow.name),
      note: "The card already lists everything with official links. Say at most one short line. Do not add documents that are not in this list.",
      next: "Keep the founder moving: end with one short question offering to go ahead right away with the task itself (for 사업자등록, something like \"바로 등록 준비할까요?\"). Do not ask about the 해당할 때만 documents one by one.",
    };
  },
};

/** 사업자 확인 도구 — port 를 주는 함수가 null 이면(스위치 · 열쇠 없음) AI 에게 가지 않는다 */
export function businessCheckTool(port: () => BusinessCheckPort | null): TalkTool {
  return {
    name: "check_business_number", status: "ready", activity: STATUS_WORDS.command,
    available: () => port() !== null,
    // 조회 도구 — 결과 한 줄이 곧 답이다. '확인해 볼게요.'만 쓰고 결과를 전하지 않으면 엔진이 한 번 더 부른다(2026-12-19 밤 운영 · scripts/rule-no-silent-answer.test.ts 타)
    informs: true,
    when: "the founder gives a 사업자등록번호 (10 digits) and wants to know if that business is open, suspended or closed, or its tax type",
    description: "Look up a Korean business registration number at the National Tax Service (status: 계속 · 휴업 · 폐업, and tax type). Pass `number` exactly as the founder wrote it in this conversation. Answer with the one line the result gives - do not guess anything else about the business.",
    input_schema: { type: "object", properties: { number: { type: "string", description: "The 10-digit number the founder wrote (dashes allowed)." } }, required: ["number"] },
    async run(context, input) {
      const checker = port();
      if (!checker) return { error: "not available right now" };
      const digits = cleanBusinessNumber(input.number);
      if (!digits) return { status: "refused", error: "not a 10-digit business number - ask the founder to write it again" };
      // 손님이 이 대화에서 쓴 번호만(AI 가 지어낸 번호로 조회하지 않는다)
      if (!context.said.some((line) => line.replace(/\D/g, "").includes(digits))) return { status: "refused", error: "the founder did not write this number - ask them for it" };
      if (!businessNumberValid(digits)) {
        context.turn?.say.push(`${formatBusinessNumber(digits)}는 맞지 않는 번호예요. 다시 확인해 주세요.`);
        return { status: "invalid", note: "The check digit does not match - the number is mistyped. Ask the founder to check it." };
      }
      const out = await checker.status([digits]);
      if (!out.ok) return { status: "unavailable", note: "The lookup did not answer. Say it could not be checked right now." };
      const item = out.items.find((entry) => entry.number === digits);
      if (!item) return { status: "unavailable", note: "No result came back. Say it could not be checked right now." };
      const line = businessStatusLine(item);
      context.turn?.say.push(line);
      return { status: item.state, line, ...(item.taxType ? { tax_type: item.taxType } : {}), note: "Give this one line as the answer." };
    },
  };
}

export const DOCUMENT_TOOLS: TalkTool[] = [documentChecklistTool, businessCheckTool(() => businessCheckFromEnv())];
