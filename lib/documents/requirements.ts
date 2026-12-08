import { z } from "zod";
import raw from "../../data/documents/requirements.json";
import { FACT_FILES, checkFacts, isOfficialSource, normalizeFactText, seoulToday, type BusinessFact } from "../business-facts";
import type { WorkBoard, WorkItem, WorkSource } from "../work/types";

/*
 * 서류 표 — 정본 한 곳(data/documents/requirements.json). 한 줄 = 한 일(사업자등록 · 통신판매업 신고 · 상가 임대차 …).
 * 일마다: 언제 필요한가 한 줄 · 서류 목록(이름 · 누가 떼나 · 떼는 곳(기관 이름 + 공식 주소) · 온라인 되나 · 유효 기간 · 조건 · 주의) · 출처(공식 주소 · 확인 날짜).
 * 원칙
 *   - 공식 출처(정부 · 공공기관 누리집)에서 직접 확인한 사실만 적는다. 확인 못 한 서류 · 주소는 넣지 않는다(PR 설명에 '확인 못 함'으로 적는다)
 *   - 한국 사업 정보 자료(data/business-facts)에 이미 확인된 사실은 다시 적지 않고 facts 로 그 항목을 가리킨다.
 *     그 항목에서 가져온 서류는 evidence(그 항목 답 안의 말 그대로)를 단다 — 시험이 답 안에 있는지 본다
 *   - 표에 없는 일은 '표에 없는 일'로 답한다(AI 가 서류를 지어내지 않는다)
 * 대화 도구는 lib/documents/tool.ts, 규칙 시험은 scripts/documents-requirements.test.ts.
 */

/** 출처 · 떼는 곳으로 받는 곳 — 정부 공식 도메인(lib/business-facts isOfficialSource)과 .or.kr 을 쓰는 공공기관 몇 곳 */
const PUBLIC_EXTRA_HOSTS = new Set(["www.nhis.or.kr", "ols.semas.or.kr", "www.4insure.or.kr"]);
export function isPublicSource(url: string): boolean {
  if (isOfficialSource(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && PUBLIC_EXTRA_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** 누가 떼나 — write 내가 써요 · issue 기관에서 떼요 · own 이미 가진 것(계약서 · 신분증 …) · official 담당 공무원이 확인해요(동의하면 안 내도 된다) */
export const DOC_WHO = ["write", "issue", "own", "official"] as const;
export type DocWho = typeof DOC_WHO[number];
export const DOC_WHO_LABEL: Record<DocWho, string> = { write: "직접 써요", issue: "떼요", own: "가진 것", official: "공무원 확인" };
const WHO_SOURCE: Record<DocWho, WorkSource> = { write: "make", issue: "issue", own: "own", official: "check" };

const documentSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,30}$/),
  name: z.string().trim().min(2).max(60),
  who: z.enum(DOC_WHO),
  /** 떼는 곳 — 이미 가진 것(own)만 주소 없이 이름만 둔다 */
  where: z.object({ name: z.string().trim().min(2).max(60), url: z.string().url().optional() }),
  /** 온라인으로 되나 — null 은 확인 못 함(화면에 적지 않는다) */
  online: z.boolean().nullable(),
  validity: z.string().trim().min(2).max(60).optional(),
  condition: z.string().trim().min(2).max(80).optional(),
  caution: z.string().trim().min(5).max(160).optional(),
  /** facts 로 가리킨 한국 사업 정보 항목의 답 안에 있는 말 그대로 — 이 서류가 그 항목에서 왔다는 근거 */
  evidence: z.string().trim().min(2).max(80).optional(),
});
const requirementSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/).max(40),
  name: z.string().trim().min(2).max(30),
  /** 손님이 그 일을 부르는 말 — AI 가 고를 때 쓰는 목록에 함께 적는다 */
  keywords: z.array(z.string().trim().min(2).max(20)).min(1).max(10),
  when: z.string().trim().min(5).max(120),
  facts: z.array(z.string()).max(5),
  notes: z.array(z.string().trim().min(5).max(160)).max(4),
  sources: z.array(z.object({ url: z.string().url(), title: z.string().trim().min(2).max(160) })).min(1),
  checkedAt: isoDate,
  recheckBy: isoDate,
  documents: z.array(documentSchema).min(1).max(12),
});
export type RequirementDocument = z.infer<typeof documentSchema>;
export type Requirement = z.infer<typeof requirementSchema>;
export type RequirementIssue = { id?: string; message: string };

/** 표를 검사한다 — 모양 · 공식 주소 · 날짜 · 같은 id · 가리킨 사실이 확인된 항목인지 · evidence 가 그 답 안에 있는지 */
export function checkRequirements(input: unknown, today: string, facts: readonly BusinessFact[]): { rows: Requirement[]; issues: RequirementIssue[] } {
  const rows: Requirement[] = [], issues: RequirementIssue[] = [];
  if (!Array.isArray(input)) return { rows, issues: [{ message: "표는 배열이어야 해요" }] };
  const seen = new Set<string>();
  for (const item of input) {
    const parsed = requirementSchema.safeParse(item);
    const id = typeof (item as { id?: unknown })?.id === "string" ? (item as { id: string }).id : undefined;
    if (!parsed.success) { issues.push({ id, message: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" · ") }); continue; }
    const row = parsed.data, problems: string[] = [];
    if (seen.has(row.id)) problems.push("같은 일 id 가 두 번");
    seen.add(row.id);
    for (const source of row.sources) if (!isPublicSource(source.url)) problems.push(`공식 출처가 아니에요: ${source.url}`);
    if (row.checkedAt > today) problems.push("확인 날짜가 미래예요");
    if (row.recheckBy <= row.checkedAt) problems.push("다시 확인 날은 확인 날 뒤여야 해요");
    if (row.recheckBy < today) problems.push("다시 확인 날이 지났어요 — 출처를 다시 열어 확인하고 날짜를 고친다");
    const linked = row.facts.map((factId) => facts.find((fact) => fact.id === factId));
    row.facts.forEach((factId, index) => { if (!linked[index]) problems.push(`가리킨 사실이 없거나 확인되지 않았어요: ${factId}`); });
    const docIds = new Set<string>();
    for (const doc of row.documents) {
      if (docIds.has(doc.id)) problems.push(`같은 서류 id: ${doc.id}`);
      docIds.add(doc.id);
      if (doc.who !== "own" && !doc.where.url) problems.push(`${doc.name}: 떼는 곳 주소가 없어요`);
      if (doc.where.url && !isPublicSource(doc.where.url)) problems.push(`${doc.name}: 떼는 곳이 공식 주소가 아니에요: ${doc.where.url}`);
      if (doc.evidence && !linked.some((fact) => fact && normalizeFactText(fact.answer).includes(normalizeFactText(doc.evidence!)))) problems.push(`${doc.name}: 근거 말이 가리킨 사실 답에 없어요: ${doc.evidence}`);
    }
    if (problems.length) { issues.push({ id: row.id, message: problems.join(" · ") }); continue; }
    rows.push(row);
  }
  return { rows, issues };
}

let cached: Requirement[] | null = null;
/** 검사를 지난 표(확인된 사실만) — 한 번 읽어 둔다 */
export function requirements(): Requirement[] {
  if (cached) return cached;
  const today = seoulToday();
  const facts = checkFacts(FACT_FILES, today).facts.filter((fact) => fact.status === "verified");
  cached = checkRequirements(raw, today, facts).rows;
  return cached;
}
export const requirementIds = () => requirements().map((row) => row.id);
export const findRequirement = (id: unknown) => (typeof id === "string" ? requirements().find((row) => row.id === id.trim()) ?? null : null);

/** AI 에게 줄 일 목록 한 줄 — 표에서 만든다(손으로 두 번 적지 않는다) */
export const requirementMenu = () => requirements().map((row) => `${row.id} = ${row.name} (${row.keywords.slice(0, 3).join(", ")})`).join("; ");

/** 서류 한 장 → 상황판 항목(lib/work) — 지금 서류 카드 · 저장 틀을 그대로 쓴다 */
export function requirementItem(doc: RequirementDocument, row: Requirement): WorkItem {
  return {
    id: doc.id, name: doc.name, reason: row.when, due: doc.validity ?? null, where: doc.where.name, source: WHO_SOURCE[doc.who], condition: doc.condition ?? null,
    who: doc.who, ...(doc.where.url ? { link: doc.where.url } : {}), ...(doc.caution ? { caution: doc.caution } : {}), ...(doc.online !== null ? { online: doc.online } : {}),
  };
}

/** 일 하나의 서류 체크리스트 판 — 처음엔 모두 '아직'(올려 주세요). '있어요'는 has, 파일을 올리면 준비됨 */
export function requirementBoard(row: Requirement, id: string, now: Date): WorkBoard {
  return {
    id, revision: 1, updatedAt: now.toISOString(), unread: [], transcribed: false, task: row.id,
    rows: row.documents.map((doc) => ({ item: requirementItem(doc, row), status: "customer" as const, files: [], blanks: [] })),
  };
}
