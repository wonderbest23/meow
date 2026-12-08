import { STATUS_WORDS } from "../agent/status-words";
import { businessCheckFromEnv } from "../business-check/config";
import { businessNumberValid, cleanBusinessNumber, formatBusinessNumber } from "../business-check/number";
import { businessStatusLine, type BusinessCheckPort } from "../business-check/port";
import { documentsCard } from "../talk/documents";
import type { TalkTool } from "../talk/tools";
import { requirementsCard } from "./card";
import { findRequirement, requirementBoard, requirementIds, requirementMenu } from "./requirements";

/*
 * 대화 도구 둘 — lib/talk/tools.ts 의 표에는 `...DOCUMENT_TOOLS` 한 줄만 들어간다(여럿이 같이 고치는 파일이라).
 *   document_checklist      읽기 도구(승인 카드 없음). "○○ 하려면 뭐가 필요해?" → 서류 표(lib/documents/requirements.ts)에서 그 일의 체크리스트 카드.
 *                           일 고르기는 AI 가 — 일 id 목록은 표에서 만들어 설명에 넣는다(손으로 두 번 적지 않는다). 표에 없는 일이면 카드 없이 '표에 없는 일' 결과
 *                           (AI 가 서류를 지어내지 않게 결과에 그렇게 적는다). 판은 서류 카드 저장소(context.documents — 로그인한 계정)에 둔다
 *   check_business_number  국세청 사업자등록 상태조회(lib/business-check). 스위치 + 열쇠가 있을 때만 AI 에게 간다. 번호는 손님이 이 대화에서 말한 것 · 검증 숫자가 맞는 것만
 * 규칙 시험: scripts/documents-requirements.test.ts
 */
export const NOT_IN_TABLE_SAY = "그 일은 아직 서류 표에 없어요.";

export const documentChecklistTool: TalkTool = {
  name: "document_checklist", status: "ready", activity: STATUS_WORDS.command,
  available: (context) => Boolean(context.documents),
  when: "the founder asks what documents (서류) are needed for a business task - 사업자등록, 통신판매업 신고, 상가 임대차 계약, 확정일자, 직원 채용, 정책자금, 영업신고 and the like (\"○○ 하려면 뭐가 필요해?\")",
  get description() {
    return `Show the official checklist card for one task from 오늘창업's documents table (each document with where to get it, an official link, '있어요' and file upload). Pick \`task\` from this list: ${requirementMenu()}. If the task the founder asks about is not in the list, pass task "other" with \`asked\` = their words: the result says it is not in the table - then say so in one short sentence and do not list documents from memory. Never add, remove or rename documents yourself; the card is the answer, so after it say at most one short line.`;
  },
  get input_schema() {
    return { type: "object", properties: { task: { type: "string", enum: [...requirementIds(), "other"] }, asked: { type: "string", description: "The founder's words when task is other." } }, required: ["task"] };
  },
  async run(context, input, callId) {
    const documents = context.documents;
    if (!documents) return { error: "not available right now" };
    const row = findRequirement(input.task);
    if (!row) {
      context.turn?.say.push(NOT_IN_TABLE_SAY);
      return { found: false, status: "not_in_table", note: "This task is not in 오늘창업's documents table. Tell the founder it is not in the table yet. Do not list documents, offices or links from memory." };
    }
    const board = requirementBoard(row, documents.deps.newId(), documents.deps.now());
    if (!(await documents.deps.store.saveBoard(context.ownerHash, board, null))) return { error: "could not save the checklist - call again" };
    const card = requirementsCard(board, row);
    context.emit({ type: "card", card: documentsCard(callId, card) });
    context.turn?.say.push(`${row.name}에 필요한 서류예요.`);
    return {
      found: true, task: row.id, board: board.id, when: row.when,
      documents: row.documents.map((doc) => ({ id: doc.id, name: doc.name, who: doc.who, where: doc.where.name, ...(doc.condition ? { only_if: doc.condition } : {}) })),
      ...(row.notes.length ? { notes: row.notes } : {}),
      note: "The card already lists everything with official links. Say at most one short line. Do not add documents that are not in this list.",
    };
  },
};

/** 사업자 확인 도구 — port 를 주는 함수가 null 이면(스위치 · 열쇠 없음) AI 에게 가지 않는다 */
export function businessCheckTool(port: () => BusinessCheckPort | null): TalkTool {
  return {
    name: "check_business_number", status: "ready", activity: STATUS_WORDS.command,
    available: () => port() !== null,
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
