// 섹션 단위 AI 생성기 — 답변을 프롬프트로 만들어 Claude/OpenAI가 그 섹션 본문(마크다운)을 생성.
// 리얼리티 게이트 철학 유지: 근거 없는 경쟁사 실명·시장수치·인터뷰를 지어내지 않고 "추가 정의 필요"로 표기.

import { completeText, streamText, type LLMConfig } from "../llm/complete";
import { chapterRef, chaptersForType, financialTableOwner, hasRoadmap, type PlanChapterDef, type PlanSectionDef } from "./blueprint";
import { questionsForSection } from "./questions";
import { planTypeGuidanceBlock } from "./plan-type-guidance";
import type { SectionBusinessContext } from "./context/section";
import { COACH_WRITER_RULES } from "./coach";
import { patchSectionIssues, reviewCoachSection, type CoachReviewEvent } from "./coach-review";
import { DOCUMENT_SECTOR_FOCUS, documentEditorialPrompt, documentSector } from "./document-editorial";
import { checkDocumentQuality, qualityRepairIssues } from "./document-quality";
import { boundedIntakeContext, intakeContextEvidence, INTAKE_CONTEXT_RULES, type IntakeContextInput } from "./intake-context";
import { compactCoachContext, intakeDataOnly, onePlaceNotes, SECTION_PROMPT_V3_EXAMPLES, sectionPromptV3Rules } from "./section-prompt-v3";
import { ESSENTIAL_GROUP_NAMES, essentialGroup, essentialsForChapter } from "./industry-essentials";
import { removeUndecidedOwned } from "./owned-decisions";
import { rewriteZeroShare } from "./break-even-wording";
import { quoteCandidateLines, quoteCandidatesForSection, type PhilosophyQuote } from "./philosophy-quotes";
import { guardSectionQuotes } from "./quote-guard";
import { decisionBlockOwner, proseBudget, sectionCharCount } from "./length-budget";
import { flattenNestedParensInMarkdown, politeTableCells, weekCells } from "./plain-style";

/*
 * 장 작성 지시문 v3(section-prompt-v3.ts) — 상담으로 만든 계획서(공통 사업 정보가 있는 것)의 기본(2026-10-10 블라인드 검토 3회로 결정).
 * 예전 방식으로 만든 계획서(섹션별 답변만 있는 것)는 기존 지시문을 쓴다. PLAN_SECTION_PROMPT=v1 이면 모두 기존 지시문(되돌리는 스위치).
 */
const promptV3 = (input: Pick<SectionGenInput, "coachContext">) => !!input.coachContext && process.env.PLAN_SECTION_PROMPT !== "v1";

const SYSTEM_PROMPT = [
  "당신은 한국에서 실제로 실행할 사업계획서의 한 섹션을 작성하는 선임 사업전략가입니다.",
  "이 작업은 소설·광고 창작이 아닙니다. 오직 사용자가 제공한 답변만 확정 사실로 사용할 수 있습니다.",
  "고객 인터뷰·설문·매출·시장규모·성장률·경쟁사 실명·수상·특허·제휴·후기 같은 사실을 스스로 만들어내지 마세요.",
  "단, [공식 원문 검색을 통해 확보한 시장 근거] 블록이 제공되면 그 안의 정보는 사용할 수 있습니다. 그 블록의 수치·기관명·기준일·URL은 변경하거나 추정하지 말고 전달된 값 그대로 쓰세요.",
  "근거가 없는 수치나 주장은 반드시 '추가 정의 필요' 또는 '검증 필요'로 표기하고, 미래형·조건형 문장을 사용하세요.",
  "다만 그 표기를 문장마다 반복하지 마세요. 본문에서는 미확정인 값 뒤에 '(확인 필요)'를 한 번만 붙이고 넘어갑니다. 같은 표기가 한 섹션에 세 번을 넘으면 실패로 간주합니다.",
  /*
   * 확인 목록은 문서 전체에 하나만 둔다. 예전엔 섹션마다 '참고 사항' 목록이 붙어 9개 섹션에서 같은 항목(상호 확정·인허가 문의·수요 설문)이
   * 아홉 번 반복됐다(운영 2026-09-30 실제 문서). 돈을 낸 사람에게는 분량 채우기로 읽힌다.
   */
  "섹션마다 '참고 사항'·'추가 정의 필요 항목' 같은 확인 목록을 만들지 마세요. 확인할 일은 문서 마지막 섹션(핵심 요약)의 '실행 전 확인 목록' 한 곳에만 모읍니다.",
  "그 확인 목록의 각 항목에는 '어디서 어떻게 확인하는지'를 한 줄로 붙입니다. 모른다고만 하는 문서는 읽는 사람이 다음 행동을 할 수 없습니다. 예: 상권·유동인구는 소상공인 상권정보시스템(sg.sbiz.or.kr), 업종·시장 통계는 KOSIS 국가통계포털, 임대료·설비 비용은 실제 견적서 2~3곳 비교, 인허가는 관할 시·군·구청 담당 부서 문의.",
  "출처 표시는 AI가 제안하거나 가정한 내용에만 짧게 '(제안)'·'(가정)'으로 붙입니다. 사용자가 알려 준 내용에는 표시하지 않고, 표에 출처 구분 열을 만들지 않습니다.",
  "섹션은 소제목(##, ###)으로 구조화하고, 비교·구성·수치 정리에 적합하면 마크다운 표를 사용하세요.",
  "각 문단은 이 사업에만 해당하는 구체적 내용으로 쓰고, 다른 업종에 복붙해도 말이 되는 범용 문장은 실패로 간주합니다.",
  "과장, 성공 보장, 가상 고객 인용을 금지하고, 존재하지 않는 경쟁사·URL을 만들지 마세요. 단, 시장 근거 블록에 제공된 sourceUrl 은 실제 검색 인용에서 확인된 주소이므로 인용할 수 있습니다.",
  "출력은 해당 섹션의 마크다운 본문만 작성하세요. 최상위 제목(#)이나 코드펜스는 넣지 마세요.",
  /*
   * 쉬운 문장 — 예전 문서는 '가치 제안 고도화', '타깃 세그먼트', '수익성 제고' 같은 말로 차 있어
   * 논문처럼 읽혔다(사용자 피드백 2026-10). 읽는 사람은 처음 창업하는 대표다.
   */
  "",
  "[읽기 쉬운 문장]",
  "읽는 사람은 사업계획서를 처음 써 보는 대표와 가족·동업자입니다. 중학생도 한 번 읽고 이해할 수 있는 말로 씁니다.",
  "어려운 한자어·영어·업계 용어 대신 일상어를 씁니다. 예: '타깃 세그먼트'→'주요 고객', '가치 제안'→'고객이 얻는 것', '수익 모델'→'돈 버는 방법', '고도화'→'더 좋게 만들기', '제고'→'높이기', '영위하다'→'운영하다', '리텐션'→'다시 찾는 비율', 'KPI'→'확인할 숫자', '니즈'→'필요한 것'.",
  "손익분기점·객단가·원가율처럼 꼭 필요한 용어는 처음 나올 때 괄호로 쉽게 풀어 줍니다. 예: 객단가(손님 한 명이 한 번에 내는 돈).",
  "한 문장에는 한 가지 내용만 담고, 한 문장은 60자 안팎으로 짧게 끊습니다. '~함', '~임', '~제고' 같은 명사로 끝내는 문장 대신 '~합니다', '~입니다'로 씁니다.",
  "추상적인 말보다 장면이 그려지는 말을 씁니다. 예: '고객 접점 강화' 대신 '가게 앞 입간판과 네이버 지도에 메뉴 사진을 올립니다'.",
  "표의 머리글과 소제목도 같은 기준으로 쉬운 말로 씁니다. 단, 정부지원사업 양식이 정한 항목명(문제인식·실현가능성·성장전략 등)은 그대로 둡니다.",
].join("\n");

/*
 * 한 섹션에 허용하는 출력 한도.
 *
 * 예전에는 4,000이었는데, 운영에서 실제로 재 보니 출력이 정확히 4,000에
 * 걸린 응답이 나왔다. 출력이 한도와 같다는 건 할 말을 마쳐서 멈춘 게 아니라
 * 잘렸다는 뜻이다 — 문장 중간에서 끊긴 본문이 그대로 저장되고 있었다.
 *
 * 생각 토큰이 같은 예산을 나눠 쓰기 때문에 깊이 생각할수록 본문 자리가
 * 줄어든다. 측정된 평균이 3,663이라 4,000에는 여유가 없었다.
 * 한도를 늘려도 필요 없는 섹션은 예전만큼만 쓰므로 대부분의 비용은 그대로다.
 */
export const SECTION_MAX_TOKENS = 8000;

/*
 * 한도를 늘렸으니 오래 걸리는 응답도 생긴다. 기본 제한(120초)에 걸려
 * 실패하면 잘림을 고치려다 통째로 못 받는 게 되므로 함께 늘린다.
 */
/*
 * 장 하나 쓰는 데 기다리는 시간. 실측(2026-10-11, Opus 5.5): 초당 약 107~111토큰, 가장 긴 장(비용) 89초·9,574토큰.
 * 출력 상한(본문 8,000 + 생각 여유분 8,192 = 16,192토큰)을 다 쓰면 약 150초라 180초는 여유가 30초뿐이었다 — API가 붐빌 때 느려지는 것까지 240초로 둔다.
 * 장마다 워크플로 단계 시간(15~30분) 안에서 돈다.
 */
export const SECTION_TIMEOUT_MS = 240_000;

function formatAnswers(answers: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(answers)) {
    if (v == null || v === "") continue;
    const val = Array.isArray(v) ? v.join(", ") : String(v);
    lines.push(`- ${k}: ${val}`);
  }
  return lines.length ? lines.join("\n") : "(제공된 답변 없음 — 일반 구조로 작성하되 모든 수치는 '추가 정의 필요'로 표기)";
}

export interface BusinessInfo {
  name?: string;
  nameConfirmed?: boolean;
  description?: string;
  role?: string;
  industry?: string;
  region?: string;
  stage?: string;
}

export interface SectionGenInput extends IntakeContextInput {
  chapter: PlanChapterDef;
  section: PlanSectionDef;
  answers: Record<string, unknown>;
  planTitle?: string;
  /** 플랜 유형 — 누구에게 보여줄 문서인지에 따라 서술 관점이 달라진다 */
  planType?: string;
  /** 시작 단계에서 입력한 사업 정보 — 모든 섹션의 공통 맥락 */
  business?: BusinessInfo;
  /** 앞 섹션 요약(일관성용, 선택) */
  priorSummary?: string;
  /** 계산된 재무표(마크다운) — 표·차트를 본문에 싣는 '한 섹션'에만 넘긴다 */
  financialsMarkdown?: string;
  /** 표 없이 핵심 수치만 — 다른 섹션이 같은 숫자를 인용할 때 쓴다 */
  financialsReference?: string;
  /**
   * 지켜야 할 선 계산(중단선 · 초기 지출 한도 · 자리 판단 · 매출이 없어도 버티는 기간) — 실행 요약 끝에 붙인다(section-service.ts intakeSectionBlocks).
   * 돈 장이 표까지 장 분량 한도(length-budget.ts) 안에 들게 돈 장 블록에서 떼어 냈다.
   */
  decisionsMarkdown?: string;
  /** 돈 장에서 떼어 낸 지켜야 할 선 계산이 붙는 장(돈 장에만 넘긴다) — 돈 장 본문이 그 계산을 다시 풀지 않게 */
  decisionsIn?: string;
  /**
   * 아직 해결되지 않은 답변 충돌.
   * 어느 쪽이 맞는지 확정되지 않았으므로 AI가 한쪽을 골라 단정하지 않도록 알려준다.
   */
  conflicts?: Array<{ title: string; detail: string }>;
  /**
   * 공식 원문 검색으로 확보한 시장 근거 — 이 섹션에 관련된 것만 넘긴다
   * (lib/plan-builder/market-research.ts evidenceForSection). 없으면 예전과 같다.
   */
  evidence?: PromptEvidence[];
  /**
   * AI 사업 분석으로 구조화한 맥락 — 이 섹션에 필요한 필드만(lib/plan-builder/context/section.ts).
   * 확정 정보와 AI 추정을 갈라서 넘기고, 추정은 사실로 쓰지 못하게 한다. 없으면 예전과 같다.
   */
  context?: SectionBusinessContext;
  coachContext?: string;
  /** 문서 설계도 — 섹션을 동시에 쓸 때 각 섹션이 맡을 범위(한 실행의 모든 섹션에 똑같다) */
  outline?: string;
  operatingContext?: string;
  /** Complete current paragraphs for deterministic duplication checks, never used as numeric evidence. */
  priorSections?: string[];
  /** 계획서 id — 장마다 고르는 철학자의 말 후보 순서를 정한다(같은 계획서는 같은 후보, 장끼리 겹치지 않음). 없으면 계획서 제목 */
  planId?: string;
}

export interface PromptEvidence {
  metric: string;
  value: string;
  unit?: string;
  sourceName: string;
  sourceUrl: string;
  observedAt: string;
  note?: string;
  verification?: string;
}

/**
 * 근거 블록. 숫자·기관·기준일·URL 은 검색 결과에서 온 값 그대로이고,
 * 모델은 이 목록 밖의 시장 수치를 만들 수 없다.
 * 사용자 답변과 어긋나면 한쪽을 정답으로 고르지 말고 충돌을 적게 한다 —
 * consistency.ts 가 답변끼리의 충돌을 다루는 것과 같은 태도다.
 */
export function formatEvidence(evidence?: PromptEvidence[]): string {
  if (!evidence?.length) return "";
  const items = evidence.map((e, i) =>
    [
      `${i + 1}.`,
      `지표: ${e.metric}`,
      `값: ${e.value}${e.unit && !e.value.includes(e.unit) ? ` ${e.unit}` : ""}`,
      `기관: ${e.sourceName}`,
      `기준일: ${e.observedAt || "원문 확인 필요"}`,
      `원문: ${e.sourceUrl}`,
      e.note ? `적용 시 주의: ${e.note}` : "",
      `확인 상태: ${e.verification === "verified" ? "공식 API 확인" : e.verification === "user_supplied" ? "사용자 입력" : "공식 원문 검색 결과 · 원문 재확인 권장"}`,
    ].filter(Boolean).join("\n"),
  );
  return [
    "\n[공식 원문 검색을 통해 확보한 시장 근거]",
    ...items,
    "",
    "이 블록의 숫자와 기관명, 기준일, URL 은 실제 검색 결과에서 전달된 데이터입니다.",
    "본문에서 시장 수치가 필요한 경우 이 목록에 존재하는 수치만 사용할 수 있습니다.",
    "목록에 존재하지 않는 시장규모·성장률·고객 수·사업체 수를 새로 만들지 마세요.",
    "출처를 사용할 때 기관명과 기준일을 함께 적으세요. 예: '통계청 ○○통계 기준 2025년 ○○는 약 000명으로 집계되었다.' 또는 '○○는 000개로 확인된다(소상공인시장진흥공단, 2025).'",
    "URL 을 새로 만들거나 수정하지 마세요. 같은 출처를 문장마다 반복하지 말고, 섹션 끝에 '### 참고 근거' 목록으로 '- 기관 자료명 (기준일) — [원문](URL)' 형식으로 한 번만 모으세요.",
    "확인 상태가 '원문 재확인 권장'인 자료는 공식 검색 원문을 기반으로 수집되었으나 사람의 최종 재확인이 남아 있는 자료입니다. 이를 '정부에서 검증 완료된 수치'라고 표현하지 마세요.",
    "사용자 입력 수치와 이 근거가 충돌하면 공식 검색 근거를 자동으로 '정답'으로 확정하지 마세요. 둘의 기준연도·집계범위·시장 정의가 다를 수 있습니다. 충돌 사실을 간단히 표시하고 확인이 필요하다고 작성하세요.",
  ].join("\n");
}

/** 충돌을 프롬프트 블록으로 — 지어내지 말고 미확정임을 드러내라고 지시한다. */
function formatConflicts(conflicts?: Array<{ title: string; detail: string }>): string {
  if (!conflicts?.length) return "";
  return [
    "\n[해결되지 않은 답변 충돌]",
    ...conflicts.map((c) => `- ${c.title}: ${c.detail}`),
    "",
    "위 항목은 사용자의 답변끼리 어긋나 어느 쪽이 맞는지 확정되지 않은 상태입니다.",
    "해당 내용을 단정적으로 서술하지 마세요. 두 값(또는 두 진술)이 모두 존재한다는 사실을 밝히고 '확정 필요'로 표기하세요.",
    "임의로 한쪽을 골라 사실처럼 쓰거나, 평균·중간값을 내어 새로운 수치를 만들지 마세요.",
    "충돌과 무관한 내용은 평소대로 작성하세요.",
    "충돌 설명은 본문에서 한 문단 이내로만 다루고 '(확정 필요)'로 표시하세요. 본문이 충돌 설명으로 채워지지 않게 하세요.",
  ].join("\n");
}

/**
 * 구조화된 맥락 블록.
 * 확정 정보는 사실로, AI 추정은 '참고'로만. 추정으로 숫자·시장·경쟁사·고객 행동을 만들지 못하게 하고,
 * 같은 내용을 섹션마다 되풀이하지 않도록 "관점을 잡는 참고"라고 못 박는다.
 */
export function formatContext(ctx?: SectionBusinessContext, opts?: { hasFinancialBlock?: boolean }): string {
  if (!ctx) return "";
  if (!ctx.confirmed.length && !ctx.inferred.length && !ctx.hints.length && !ctx.metrics.length && !(ctx.finance && !opts?.hasFinancialBlock)) return "";
  const lines: string[] = ["\n[이 사업의 구조화된 맥락]"];
  if (ctx.confirmed.length) {
    lines.push("", "확정된 정보(사용자가 직접 적었거나 확인한 것):");
    for (const c of ctx.confirmed) lines.push(`- ${c.label}: ${c.value}`);
  }
  if (ctx.inferred.length) {
    lines.push("", "AI 추정 참고정보(사용자가 확인하지 않음):");
    for (const c of ctx.inferred) lines.push(`- ${c.label}: ${c.value} (추정)`);
  }
  if (ctx.metrics.length) {
    lines.push("", "[사용자가 확인한 사업 핵심 지표]");
    for (const m of ctx.metrics) {
      const unit = m.unit && !m.value.includes(m.unit) ? m.unit : "";
      lines.push(`- ${m.label}: ${m.value}${unit}${m.source === "calculation" ? " (계산값 — 사용자 확인함)" : ""}`);
    }
    lines.push(
      "이 값들은 사용자가 직접 답했거나 확인한 값입니다. 새 숫자를 만들지 말고 필요한 경우 이 값만 사용하세요.",
      "이름에 (예상)이 붙은 값은 사용자의 계획·추정치입니다. 이미 달성한 실적처럼 쓰지 마세요.",
    );
  }
  if (ctx.hints.length) {
    lines.push("", "이 사업 구조에서 생각할 것(관점 힌트이지 사실이 아님):");
    for (const h of ctx.hints) lines.push(`- ${h}`);
  }
  if (ctx.finance && !opts?.hasFinancialBlock) {
    lines.push("", "계산된 재무 핵심값(시스템 계산 — 다시 계산하지 말고 인용만):", ctx.finance);
  }
  if (ctx.unknowns.length) {
    lines.push("", `아직 정해지지 않은 것: ${ctx.unknowns.join(", ")} — 값을 만들지 말고 필요하면 '추가 정의 필요'로 둔다.`);
  }
  lines.push(
    "",
    "[맥락 사용 규칙]",
    "- 확정된 정보는 사실로 사용할 수 있습니다.",
    "- AI 추정 참고정보는 사업 구조를 이해하는 참고자료일 뿐입니다. 사용자가 확정한 사실처럼 쓰지 말고, 필요하면 '~를 고려할 경우' 같은 조건형으로만 언급하세요.",
    "- 추정을 이용해 숫자·시장규모·가격·성과·경쟁사·고객 행동을 새로 만들지 마세요.",
    "- 이 섹션 사용자 답변과 맥락이 어긋나면 사용자 답변을 우선합니다.",
    "- 이 맥락은 이 섹션의 관점을 잡기 위한 참고입니다. 맥락을 그대로 요약해 반복하지 말고, 이 섹션의 목적에 필요한 정보만 쓰세요. 앞 섹션에서 이미 설명한 내용은 반복하지 마세요.",
    "- 어느 사업에나 붙는 문장('혁신적인', '차별화된', '고객 만족 극대화', '시장 경쟁력 확보', '적극적인 홍보', '지속적인 성장')으로 문단을 채우지 마세요. 이 사업의 구조·사용자 답변·근거·계산값으로 구체적으로 쓰세요.",
  );
  return lines.join("\n");
}

function formatBusiness(b?: BusinessInfo): string {
  if (!b) return "";
  const lines: string[] = [];
  if (b.name) lines.push(b.nameConfirmed ? `- 사업명: ${b.name} (사용자가 확정한 이름입니다. '가칭'·'미확정'으로 쓰거나 다른 후보와 나란히 두지 마세요)` : `- 사업명: ${b.name}`);
  if (b.description) lines.push(`- 사업 설명: ${b.description}`);
  if (b.industry) lines.push(`- 업종: ${b.industry}`);
  if (b.region) lines.push(`- 지역: ${b.region}`);
  if (b.role) lines.push(`- 대표자 역할: ${b.role}`);
  if (b.stage) lines.push(`- 진행 단계: ${b.stage}`);
  return lines.join("\n");
}

/**
 * 시스템 프롬프트 조립 — 한 플랜의 25개 섹션에서 '글자 하나까지 똑같은' 부분만 담는다.
 *
 * 프롬프트 캐시는 앞에서부터 똑같은 만큼만 걸린다. 그래서 작성 규칙·사업 정보·
 * 문서 성격처럼 섹션이 바뀌어도 안 변하는 것을 전부 여기로 옮겼다.
 * 섹션마다 달라지는 것(챕터·질문 답변·앞 섹션 요약)은 사용자 쪽에 남는다.
 *
 * 여기에 섹션별로 달라지는 값을 넣으면 캐시가 통째로 무너진다 — 조용히,
 * 오류 없이. 이 함수에 무언가 추가할 때는 그게 25번 내내 같은지 먼저 확인할 것.
 */
export function sectionSystemPrompt(input: SectionGenInput): string {
  const biz = formatBusiness(input.business);
  if (promptV3(input)) return sectionSystemPromptV3(input, biz);
  return [
    SYSTEM_PROMPT,
    /* 계산 수치(손익분기·처리량·1인당 시간)는 섹션마다 다시 풀면 같은 숫자가 아홉 번 나온다 — 한 섹션에서만 자세히 */
    financialTableOwner(input.planType) ? `계산 블록의 수치(손익분기·처리량·건당 시간 등)를 표와 함께 자세히 쓰는 곳은 재무 섹션(${financialTableOwner(input.planType)}) 하나입니다. 다른 섹션에서는 필요할 때 결론만 한 문장으로 언급하고 같은 계산을 다시 풀거나 표로 옮기지 않습니다.` : "",
    biz ? `\n[사업 정보]\n${biz}` : `\n사업명: ${input.planTitle ?? "(미정)"}`,
    planTypeGuidanceBlock(input.planType),
    documentEditorialPrompt(input),
    input.coachContext ? COACH_WRITER_RULES : "",
    input.intakeContext ? INTAKE_CONTEXT_RULES : "",
    input.outline ? `\n[문서 설계도 — 다른 섹션도 동시에 작성 중입니다]\n이 섹션 키에 배정된 범위를 중심으로 쓰고, 다른 섹션에 맡긴 내용은 한두 문장으로만 언급하세요.\n${input.outline}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/*
 * v3: 장 작성 규칙을 section-prompt-v3.ts 한 곳에서 다시 쓴다(옛 규칙 묶음과 자료 블록 안의 규칙을 옮김, '스스로 점검' 지시는 뺌).
 * '일반'·'운영' 계획서가 아닌 옛 종류만 그 종류 안내를 덧붙인다.
 */
function sectionSystemPromptV3(input: SectionGenInput, biz: string): string {
  const operating = /운영|성장|확장/.test(`${input.business?.stage} ${input.planType}`);
  const known = !input.planType || input.planType === "일반 사업계획서" || input.planType === "사업 운영·개선 계획서";
  return [
    sectionPromptV3Rules({ operating, sectorFocus: DOCUMENT_SECTOR_FOCUS[documentSector(input)], financialOwner: financialTableOwner(input.planType) ?? undefined, decisionOwner: decisionBlockOwner(input.planType ?? "") ?? undefined, executionChapter: hasRoadmap(input.planType),
      // 장 목록은 한 계획서 안에서 모든 장이 같다(캐시 유지)
      chapters: chaptersForType(input.planType).flatMap(chapter => chapter.sections.map(section => ({ key: `${chapter.id}/${section.id}`, title: `${chapter.title} > ${section.title}`, summary: section.summary }))),
      businessTypeId: businessTypeIdOf(input.intakeContext) }),
    known ? "" : `<plan_type_note>\n${planTypeGuidanceBlock(input.planType).trim()}\n</plan_type_note>`,
    SECTION_PROMPT_V3_EXAMPLES,
    `<business>\n${biz || `사업명: ${input.planTitle ?? "(미정)"}`}\n</business>`,
    input.outline ? `<outline>\n다른 장도 동시에 쓰는 중입니다. 이 장 키에 배정된 범위를 중심으로 쓰고, 다른 장에 맡긴 내용은 한두 문장으로만 짚습니다.\n${input.outline}\n</outline>` : "",
  ].filter(Boolean).join("\n");
}

/** 공통 사업 정보(JSON)의 사업 소개·상품 값 — 업종 묶음을 고를 때 사업 설명으로 쓴다 */
function coachFieldValues(coachContext: string | undefined, keys: string[]): string[] {
  if (!coachContext) return [];
  try { return ((JSON.parse(coachContext) as { fields?: Array<{ key?: string; value?: string }> }).fields ?? []).filter(field => keys.includes(field.key ?? "") && field.value).map(field => field.value!); } catch { return []; }
}

/** 업종 자료(intake)에 든 사업 유형 id — 장별 초점을 시스템 지시문의 장 역할에 붙인다(한 계획서 안에서 모든 장이 같다) */
function businessTypeIdOf(intakeContext: string | undefined): string | null {
  if (!intakeContext) return null;
  try { return (JSON.parse(intakeContext) as { businessType?: { id?: string } }).businessType?.id ?? null; } catch { return null; }
}

/* v3 자료 블록: 규칙 문장 없이 자료만(규칙은 시스템 <sources>에 한 번) */
function contextDataV3(ctx: SectionBusinessContext | undefined, hasFinancialBlock: boolean): string {
  if (!ctx) return "";
  const list = (title: string, rows: string[]) => (rows.length ? [`${title}:`, ...rows.map(row => `- ${row}`)] : []);
  return [
    ...list("confirmed", ctx.confirmed.map(c => `${c.label}: ${c.value}`)),
    ...list("inferred", ctx.inferred.map(c => `${c.label}: ${c.value}`)),
    ...list("metrics", ctx.metrics.map(m => `${m.label}: ${m.value}${m.unit && !m.value.includes(m.unit) ? m.unit : ""}${m.source === "calculation" ? " (계산값 — 사용자 확인함)" : ""}`)),
    ...list("hints", ctx.hints),
    ...(ctx.finance && !hasFinancialBlock ? ["finance:", ctx.finance] : []),
    ...(ctx.unknowns.length ? [`unknowns: ${ctx.unknowns.join(", ")}`] : []),
  ].join("\n");
}
function evidenceDataV3(evidence?: PromptEvidence[]): string {
  return (evidence ?? []).map((e, i) => [
    `<item index="${i + 1}">`, `지표: ${e.metric}`, `값: ${e.value}${e.unit && !e.value.includes(e.unit) ? ` ${e.unit}` : ""}`, `기관: ${e.sourceName}`,
    `기준일: ${e.observedAt || "원문 확인 필요"}`, `원문: ${e.sourceUrl}`, e.note ? `적용 시 주의: ${e.note}` : "",
    `확인 상태: ${e.verification === "verified" ? "공식 API 확인" : e.verification === "user_supplied" ? "사용자 입력" : "원문 재확인 권장"}`, "</item>",
  ].filter(Boolean).join("\n")).join("\n");
}

/*
 * 목표 기간과 12주 표(계획서 품질 Q6) — 대표가 '3개월 안에'라고 답했는데 12주 표의 개업 주차와 실행 요약의 '지금 정할 것'이
 * 서로 다른 시점으로 읽혔다. 두 장이 같은 문장을 받아 같은 시점을 말하게 한다.
 */
const GOAL_PERIOD_RULE = "대표가 답한 목표 기간(coach.fields의 goal, 예: '3개월 안에')이 있으면, 12주 표의 개업(첫 판매) 주차와 실행 요약의 '지금 정할 것'이 그 기간과 같은 시점을 말하게 씁니다. 목표 기간이 개업까지를 뜻하는지 개업 뒤 목표 달성까지를 뜻하는지 자료에 없으면 한 가지로 정해 '(가정)'으로 밝히고, 12주 순서로는 그 기간 안에 개업할 수 없으면 그 사실과 몇 주가 더 필요한지를 한 번 밝힙니다. 두 장이 다른 시점을 말하면 대표가 언제 문을 여는지 알 수 없기 때문입니다. 계산 자료에 '개업(첫 판매) 주차' 줄이 있으면 12주 표의 개업(첫 판매)과 계약은 그 주차에 두고, 실행 요약도 같은 주차를 씁니다. 돈 계산의 준비 기간 고정비가 그 주차에서 나왔기 때문입니다.";

/* 이미 영업 중인 가게는 개업·계약 주차가 없다 — 목표 기간은 12주 개선 표와 실행 요약이 같은 시점을 말하게만 한다(2026-11-25 0원 점검) */
const OPERATING_GOAL_PERIOD_RULE = "대표가 답한 목표 기간(coach.fields의 goal, 예: '6개월 안에')이 있으면, 12주 표의 개선 할 일과 실행 요약의 '지금 정할 것'이 그 기간과 같은 시점을 말하게 씁니다. 이미 영업 중인 가게라 개업·계약·신고 주차는 쓰지 않습니다. 두 장이 다른 시점을 말하면 대표가 언제까지 무엇을 바꿔야 하는지 알 수 없기 때문입니다.";

/*
 * 희망적으로 말하기(2026-11-17, 실제 AI 계획서 9개 점검) — 요약 장이 '가장 큰 위험은…'·'처음에 쓸 수 있는 돈은 738,208원뿐입니다'로 시작해
 * 대표가 결론을 찾지 못했다. 같은 진짜 숫자로 '해 볼 만한 조건'을 맨 앞 한 줄에, 위험은 '지켜야 할 선'으로 뒤에 둔다. 보장하는 말은 쓰지 않는다.
 */
const HOPE_FIRST_LINE = "첫 문단의 첫 문장은 이 계획의 결론 한 줄입니다: '이 숫자라면 해 볼 만합니다. 조건은 ○○입니다'(조건은 안전선 판매량·시작 규모처럼 계산 자료의 숫자로). 계산 자료로 보아 조건이 정말 어려우면(안전선이 처리량보다 크거나 초기 지출 한도가 0원 아래) '이렇게 바꾸면 가능해집니다. ○○을 바꾸면 ○○입니다'로 씁니다. 그다음 안전선(본전)을 이 사업의 단위로 보여 주고, 안전선을 넘겼을 때 남는 돈은 계산 자료의 '계획서 맨 위 숫자 띠' 줄에 있는 경우 이름과 숫자 그대로 씁니다. 본전에서 남는 돈은 '대표 몫 0원'이 아니라 '본전(이익 0원)'으로 씁니다. 첫 소제목도 손해·부족·위험으로 시작하지 않습니다. 결론이 없으면 대표가 하라는 건지 말라는 건지 알 수 없기 때문입니다.";

/*
 * 철학자의 말 후보(2026-11-17 대표 결정, philosophy-quotes.ts) — 장마다 그 장에 맞는 자리로 3~4개, 계획서 id로 정해지는 순서, 장끼리 겹치지 않음.
 * 상담으로 만든 계획서(v3)에만 넣는다. 저장 전 거르기(quote-guard.ts)는 이 후보 밖의 인용을 지운다.
 */
export function sectionQuoteCandidates(input: Pick<SectionGenInput, "planId" | "planTitle" | "planType" | "chapter" | "section" | "coachContext">): PhilosophyQuote[] {
  if (!promptV3(input)) return [];
  // 사업 정보는 씨앗에 넣지 않는다 — 검토 원천(사업 정보 + 작성 지시문)과 작성 지시문의 후보가 달라지면 안 된다
  const seed = input.planId || input.planTitle || "";
  const keys = chaptersForType(input.planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));
  return quoteCandidatesForSection(seed, keys, `${input.chapter.id}/${input.section.id}`);
}

/** AI가 쓴 장 본문에서 출처가 맞지 않거나 후보 밖인 명언 문장을 지운다(지운 횟수는 로그) — 장마다 명언은 많아야 하나 */
/** 판매 방식 장이 정하는 일을 다른 장이 '정하지 않았다'고 쓴 문장을 뺀다(owned-decisions.ts) — 새 지시문으로 쓴 장만 */
function guardOwnedDecisions(markdown: string, input: SectionGenInput): string {
  if (!promptV3(input)) return markdown;
  const key = `${input.chapter.id}/${input.section.id}`;
  const present = new Set(chaptersForType(input.planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`)));
  const result = removeUndecidedOwned(markdown, key, present);
  if (result.removed.length) console.info("[section-owned] removed", JSON.stringify({ section: key, count: result.removed.length }));
  return result.markdown;
}

/** 본전 문구를 '본전(이익 0원)' 한 가지로(break-even-wording.ts) — AI가 '대표님 몫은 0원'으로 써도 저장 전에 같은 말로 바꾼다 */
function guardBreakEvenWording(markdown: string, input: SectionGenInput): string {
  const result = rewriteZeroShare(markdown);
  if (result.count) console.info("[section-break-even-wording] rewrote", JSON.stringify({ section: `${input.chapter.id}/${input.section.id}`, count: result.count }));
  return result.text;
}

/**
 * AI가 쓴 장 본문을 저장할 모양으로 — 문구 거르기(본전 문구 · 맡은 장의 결정 · 명언) 뒤 계산 표를 붙인다.
 * 한 번에 쓰기와 흘려 쓰기가 같은 함수를 지나간다(한쪽에만 거르기가 빠지지 않게).
 */
export function finishSection(markdown: string, input: SectionGenInput): string {
  return appendFinancials(plainStyle(guardQuotes(guardOwnedDecisions(guardBreakEvenWording(markdown, input), input), input)), input);
}

function guardQuotes(markdown: string, input: SectionGenInput): string {
  return guardSectionQuotes(markdown, { where: "section", section: `${input.chapter.id}/${input.section.id}`, allowedIds: promptV3(input) ? sectionQuoteCandidates(input).map(quote => quote.id) : undefined, maxQuotes: 1 });
}

/*
 * 저장 직전 읽기 쉬움 거르개(plain-style.ts) — 괄호 안의 괄호를 쉼표로 펴고, 표 칸의 줄인 끝맺음('기록함' · '평일 아침에 삼')을 '~합니다'로.
 * AI가 쓴 본문에만 건다(시스템이 붙이는 계산 블록은 만드는 곳에서 같은 규칙을 지킨다 — 규칙 시험 rule-plan-length-budget).
 */
export function plainStyle(markdown: string): string {
  return weekCells(politeTableCells(flattenNestedParensInMarkdown(markdown)));
}

function buildUserPromptV3(input: SectionGenInput): string {
  const tag = (name: string, body: string | undefined, attrs = "") => (body?.trim() ? `<${name}${attrs}>\n${body.trim()}\n</${name}>` : "");
  const key = `${input.chapter.id}/${input.section.id}`, executive = key === "summary/executive", roadmap = key === "summary/roadmap", overview = key === "overview/summary";
  const operating = /운영|성장|확장/.test(`${input.business?.stage} ${input.planType}`);
  const md = input.financialsMarkdown, ref = !md ? input.financialsReference : undefined;
  const answered = Object.entries(input.answers).filter(([, v]) => v != null && v !== "");
  const intake = boundedIntakeContext(input.intakeContext);
  // 업종별 필수 항목 — 이 장이 맡는 것만(industry-essentials.ts). 업종 묶음은 작성 자료의 업종·분류 코드·업종 가이드로 고른다
  const group = essentialGroup({ intakeContext: input.intakeContext, documentSector: documentSector(input), description: [input.business?.name, input.business?.description, ...coachFieldValues(input.coachContext, ["business", "offer"])].filter(Boolean).join(" ") });
  const presentKeys = new Set(chaptersForType(input.planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`)));
  const essentials = essentialsForChapter(key, group, presentKeys, { operating });
  const notes = onePlaceNotes({ chapters: [...presentKeys].map(item => ({ key: item })), financialOwner: financialTableOwner(input.planType) ?? undefined, executionChapter: hasRoadmap(input.planType), operating });
  const ownedNotes = notes.filter(note => note.owner === key), otherNotes = notes.filter(note => note.owner !== key);
  const data = [
    tag("coach", input.coachContext && compactCoachContext(input.coachContext).replace(/오늘창업\s*홈페이지/g, "사업 홈페이지")),
    // 업종 가이드·설계의 '오늘창업 홈페이지'(서비스 기능 이름)는 계획서 본문에 들어가지 않게 '사업 홈페이지'로 넘긴다(계획서 품질 Q4)
    tag("intake", intake && intakeDataOnly(intake, input.coachContext, { operating }).replace(/오늘창업\s*홈페이지/g, "사업 홈페이지")),
    tag("operating", input.operatingContext),
    tag("section_answers", answered.length ? formatAnswers(input.answers) : ""),
    tag("financials", md, ' role="이 장이 싣는 계산 결과"'),
    tag("financials", ref, ' role="참고 — 표는 돈 숫자를 맡은 장에 실림"'),
    tag("decisions", input.decisionsMarkdown, ' role="이 장 끝에 시스템이 붙이는 지켜야 할 선 계산"'),
    tag("conflicts", (input.conflicts ?? []).map(c => `- ${c.title}: ${c.detail}`).join("\n")),
    tag("context", contextDataV3(input.context, Boolean(md || ref))),
    tag("market_evidence", evidenceDataV3(input.evidence)),
    tag("industry_essentials", essentials.map(item => `- ${item}`).join("\n"), ` group="${ESSENTIAL_GROUP_NAMES[group]}"`),
    tag("prior_sections", input.priorSummary),
  ].filter(Boolean).join("\n");
  const task = [
    `작성할 장: ${input.chapter.title} > ${input.section.title} (${key})${executive ? " — 문서의 마지막 장" : ""}`,
    `이 장이 맡는 것: ${input.section.summary}`,
    // 문서 한 곳에만 쓸 말 — 이 장이 맡는 것과 맡지 않는 것을 장마다 적는다(<one_place>, 계획서 품질 Q4)
    ownedNotes.length ? `이 장에서만 쓰는 말: ${ownedNotes.map(note => note.label).join(", ")}. 다른 장은 이 말을 다시 쓰지 않으므로 여기서 빠짐없이 씁니다.` : "",
    otherNotes.length ? `이 장에서 쓰지 않는 말: ${otherNotes.map(note => `${note.label}(${chapterRef(note.owner)})`).join(", ")}.` : "",
    md ? "<financials>의 표와 그래프는 시스템이 본문 끝에 그대로 붙입니다. 본문에는 이 숫자가 무엇을 뜻하는지, 어떤 가정 위에 있는지, 무엇을 조심해야 하는지 해석을 씁니다. 표를 옮겨 적으면 같은 표가 두 번 나오기 때문입니다." : "",
    // 표 아래 문장과 겹치지 않게(2026-11-17 점검: 간이과세 안내가 본문·표 아래·12주 표에 세 번, '본전에서 대표 몫 0원'이 장마다)
    md && input.decisionsIn ? `표 아래에는 시스템이 '알아본 뒤 채움' 칸(포장·수수료 등)이 남아 안전선이 낙관적이라는 말, 과세 유형(일반·간이·면세) 안내, 본전(이익 0원)의 뜻과 1건 더 팔 때마다 생기는 대표 몫을 이미 붙입니다. 중단선·초기 지출 한도의 식·한도 나누기·자리 판단·매출이 없어도 버티는 기간은 시스템이 ${chapterRef(input.decisionsIn)} 끝에 붙이므로 이 장은 쓰지 않습니다. 본문은 이 문장들을 다시 쓰지 않고, 그 숫자로 무엇을 하면 되는지를 씁니다. 첫 소제목은 안전선을 이 사업의 단위로 보여 주며 넘기는 길로 씁니다(예: '## 하루 6건이면 안전선을 넘깁니다'). 시작 자금은 이 사업에 드는 항목(보증금·인테리어·설비·첫 재료 등)과 채우는 방법만 짧은 표로 씁니다. 표를 옮겨 적거나 같은 계산을 풀면 이 장이 장 분량 한도를 넘기 때문입니다.` : "",
    input.decisionsMarkdown ? "<decisions>의 문장과 표(중단선·초기 지출 한도·한도 나누기·자리 판단·매출이 없어도 버티는 기간)는 시스템이 이 장 끝에 그대로 붙입니다. 본문은 그 식과 표를 다시 쓰지 않고, '## 지금 정할 것'에서 가장 큰 위험을 숫자 하나씩만 짚어 무엇을 정할지 씁니다. 같은 식이 본문과 표 아래에 두 번 나오면 장이 길어지고 숫자가 되풀이되기 때문입니다." : "",
    md && !input.decisionsIn ? "표 아래에는 시스템이 '알아본 뒤 채움' 칸(포장·수수료 등)이 남아 안전선이 낙관적이라는 말, 과세 유형(일반·간이·면세) 안내, 본전(이익 0원)의 뜻과 1건 더 팔 때마다 생기는 대표 몫, 중단선·초기 지출 한도를 계산한 식을 이미 붙입니다. 본문은 이 문장들을 다시 쓰지 않고, 그 숫자로 무엇을 하면 되는지를 씁니다. 첫 소제목은 안전선을 이 사업의 단위로 보여 주며 넘기는 길로 쓰고(예: '## 하루 6건이면 안전선을 넘깁니다'), 조심스러운 경우의 모자라는 돈과 중단선은 장 뒤쪽 '지켜야 할 선' 소제목 아래에 숫자 그대로 씁니다." : "",
    ref ? `<financials>의 숫자는 ${chapterRef(financialTableOwner(input.planType) ?? "financials/expenses")}에 표로 실립니다. 이 장에서는 필요한 값만 문장 속에서 인용합니다.` : "",
    input.coachContext ? "공통 사업 정보로 실제 사업안 본문을 씁니다. 이미 정리된 AI 제안은 빈칸으로 되돌리지 않고 살려 씁니다." : "위 자료만 근거로 이 장의 본문을 씁니다.",
    overview || executive ? HOPE_FIRST_LINE : "",
    quoteCandidateLines(sectionQuoteCandidates(input)),
    executive && !hasRoadmap(input.planType) ? "첫 소제목과 첫 문단에서 이 사업의 결론(누구에게 무엇을 얼마에 팔고, 숫자로 보면 어떤지)을 말합니다. 끝에 '## 실행 전 확인 목록' 표를 하나 만들고, 앞 장들이 (확인 필요)로 남긴 것과 시작 전에 확인할 일을 겹치지 않게 5~8개로 모읍니다. 항목마다 어디서 어떻게 확인하는지 한 줄을 붙입니다." : "",
    executive && hasRoadmap(input.planType) ? "첫 소제목과 첫 문단에서 이 계획의 결론과 첫걸음을 말합니다. 가장 큰 위험은 빼지 않되 첫 문단이 아니라 '## 지금 정할 것' 안의 지켜야 할 선으로 씁니다. '## 지금 정할 것'에 가장 큰 위험 2~3개(지켜야 할 선)와 대표가 지금 정해야 할 결정을 쓰고, 마지막에 가장 먼저 할 행동 하나를 걸리는 시간과 함께 씁니다. 이 행동은 '12주 할 일과 매달 볼 숫자' 장의 1주차 할 일과 같은 일로 씁니다. 장마다 첫 행동이 다르면 대표가 무엇부터 할지 헷갈리기 때문입니다. " + (operating ? OPERATING_GOAL_PERIOD_RULE : GOAL_PERIOD_RULE) + " 결정과 판단 뒤에 할 행동도 그 장의 기준·행동과 같게 쓰고, 그 시점에 할 수 없는 행동(계약 뒤에 공간을 줄이는 것 등)은 쓰지 않습니다. 확인할 일, 12주 할 일, 매달 볼 숫자는 '12주 할 일과 매달 볼 숫자' 장이 맡으므로 표로 다시 만들지 않고 그 장을 가리킵니다. 같은 표가 두 장에 나오면 대표가 같은 내용을 두 번 읽기 때문입니다." : "",
    roadmap && operating ? [
      "이 장은 운영 중인 대표가 앞으로 12주 동안 실제로 할 개선을 정하는 장입니다. 원인은 짐작이라 틀릴 수 있으므로, 돈과 시간을 많이 쓰기 전에 원인 가설을 싸게 확인하고 매달 숫자를 보며 고치게 하려는 것입니다. 다음 세 부분을 이 순서로 씁니다.",
      "1) '## 먼저 확인할 원인 가설' — 지금 문제의 원인 가설 3개를 표(가설 | 싸게 확인하는 방법 | 이 결과면 바꾼다)로 씁니다. 기준은 자료에 있는 실적·계산 숫자로 세우고, 같은 기간끼리 비교합니다.",
      "2) '## 12주 할 일' — 표(주차 | 할 일 | 걸리는 시간 | 끝났다고 볼 기준)로 1주부터 12주까지 한 줄씩 씁니다. 매주 걸리는 시간의 합은 대표의 주당 가능 시간(hoursPerWeek)에서 영업에 드는 시간을 뺀 범위 안에 들어가게 합니다. 가설 확인이 큰 지출보다 먼저 옵니다.",
      "3) '## 매달 볼 숫자' — 매달 볼 숫자 3개를 표(숫자 | 목표 | 어디서 세는지)로 쓰고, 목표는 자료의 실적·목표 숫자에서 가져옵니다. 표 아래에 계획서를 다시 보는 때를 한 줄로 씁니다.",
    ].join("\n") : "",
    roadmap && !operating ? [
      "이 장은 대표가 앞으로 12주 동안 실제로 할 일을 정하는 장입니다. 계획은 틀리기 마련이라, 큰돈을 쓰기 전에 가장 틀리기 쉬운 가정을 싸게 확인하고 매달 숫자를 보며 고치게 하려는 것입니다. 다음 세 부분을 이 순서로 씁니다.",
      "1) '## 먼저 확인할 가정' — 틀리기 쉬운 가정 3개를 표(가정 | 싸게 확인하는 방법 | 이 결과면 바꾼다)로 씁니다. 사업 유형(intake.businessType)이 있으면 그 assumptions를 이 표의 가정으로 삼습니다. 수요 가정은 계산 자료의 '출시 전 판단' 방법으로 확인합니다. 돈을 받고 팔아 볼 수 있으면 실제 판매 수를 '판단 기준' 줄의 판매량과 같은 기간끼리 비교하고, 아직 팔 수 없으면 판매량 대신 작은 표본에서 잰 비율과 '닿아야 하는 사람 수', 경쟁 자료로 판단합니다. 비율 기준은 계산 자료에 있는 비율(10%·20%·30%) 가운데 하나를 고르고 '(제안)'으로 표시합니다. 돈을 받지 않는 관심 조사의 성공 기준은 coach.design.nextAction.doneWhen(사용자가 고친 행동이 있으면 그 doneWhen)을 글자 그대로 씁니다. 앞 장들이 그 기준을 따르므로 여기서 다른 숫자로 바꾸면 문서 안에 기준이 둘이 되기 때문입니다. doneWhen은 조사를 끝냈다고 보는 기준이고, 계약·개업을 할지는 계산 자료의 '계약·개업 전 판단' 줄로 정합니다. 그래서 수요 가정 줄의 '이 결과면 바꾼다' 칸은 비워 두지 않고, 예상 구매(응답자가 적은 수량에 그 줄의 할인 원칙 배수를 곱해 더한 값)를 처리량(하루에 만들 수 있는 양)이 아니라 본전 판매량과 같은 기간끼리 비교한 통과 기준과 할인 원칙을 그 줄의 '(제안)' 숫자 그대로 씁니다. 할인 원칙은 그 줄의 문구(배수 포함)를 그대로 인용하고 다른 말로 바꾸지 않습니다. 예약·수업 사업은 그 줄이 쓴 말('예상 예약'·'예상 등록', 예약·시술 건수, 등록 학생 수)을 그대로 쓰고 판매량·수량으로 바꾸지 않습니다. 기준 칸이 비면 대표가 조사를 마친 뒤 계약할지 정할 수 없기 때문입니다. 새로 모은 예약 의사 수만으로 판매량 기준을 채우라고 하면 닿을 수 없는 숫자가 되거나, 반대로 너무 느슨한 기준이 되기 때문입니다. 계산 자료에 '판단 기준' 줄이 없으면(가격·비용을 모를 때) 대표가 일주일에 할 수 있는 건수 가운데 얼마를 채웠는지로 기준을 세우고 '(제안)'으로 표시합니다. 모을 응답 수는 '계약·개업 전 판단' 줄의 '목표 응답 수' 하나를 그대로 쓰고(단위는 '명'), 통과 기준은 그 줄의 예상치(예상 구매 등, 단위는 판매 단위)와 본전으로만 씁니다. 단골 수·일주일 판매량을 응답 수처럼 쓰지 않습니다. 같은 문서에 목표 숫자가 여러 개로 읽히면 대표가 무엇을 모아야 하는지 모르게 되기 때문입니다. 대표의 주당 가능 시간(hoursPerWeek)과 앞 장들이 정한 영업시간(준비·판매·정리 포함, 점심과 저녁처럼 시간대가 둘이면 둘 다)이 맞지 않으면, 그 차이(주 ○시간)를 이 표의 가정 한 줄로 밝히고 하루 시간표 확인으로 확인합니다. 차이를 숨기면 대표가 감당할 수 없는 영업시간으로 계약하게 되기 때문입니다. 다른 가정의 기준도 자료에 있는 숫자로 세우고, 못 미치면 무엇을 어떻게 바꿀지 씁니다. 수요 판단은 계약 전 주에 둡니다. 매장이 있어야 신고할 수 있는 업종이면, 계약 전에 이미 신고된 공간(공유주방·팝업 매장 등)을 빌려 돈을 받고 팔아 보는 안도 함께 검토합니다. 의사 수보다 실제 판매가 수요를 더 정확히 보여 주기 때문입니다.",
      "2) '## 12주 할 일' — 표(주차 | 할 일 | 걸리는 시간 | 끝났다고 볼 기준)로 1주부터 12주까지 한 줄씩 씁니다. 사업 유형(intake.businessType)이 있으면 그 roadmap 순서를 12주의 뼈대로 삼고, 이 사업에 맞는 구체적인 일로 채웁니다. 같은 유형이면 같은 순서여야 계획이 매번 흔들리지 않기 때문입니다. 1주차는 앞 장들(<prior_sections>)이 '가장 먼저 할 일'로 쓴 일로 시작합니다. 앞 장들이 (확인 필요)로 남긴 일과 계약 전에 확인할 일(공간에서 영업할 수 있는지, 계약 조건 등)을 모두 해당 주차에 넣습니다. 확인할 일이 이 표 한 곳에 있어야 대표가 빠뜨리지 않기 때문입니다. 매주 걸리는 시간의 합은 대표의 주당 가능 시간(hoursPerWeek) 안에 들어가게 합니다. 가정 확인이 계약·인테리어처럼 큰돈 쓰는 일보다 먼저 오고, 영업 신고·사업자등록처럼 순서가 정해진 일은 그 순서대로 넣습니다. 업종 가이드(intake.industryGuide)가 있으면 그 steps를 하나도 빼지 않고 순서대로 해당 주차에 넣고(예: 계약 전 건축물 용도 확인, 신고 전 위생교육·건강진단), 표 아래에 '법정 절차의 보통 순서이고 지역마다 다를 수 있어 관할 기관에 확인한다'고 한 번 밝힙니다. 처음 하는 대표가 가장 많이 놓치는 일이고, 하나라도 빠지면 신고가 늦어져 문 여는 날이 밀리기 때문입니다. 공사·설비처럼 큰돈을 사업자등록 전에 쓰게 되면, 세금계산서에 대표자 주민등록번호를 적어 받아 두고 그 과세기간이 끝난 직후의 기한 안에 등록해야 부가세를 공제받는다는 점을 그 주차에 함께 적습니다. 이 공제는 일반과세자 기준이고, 간이과세자로 등록하면 산 금액의 0.5%만 공제되며 내야 할 세금보다 많아도 돌려받지 않는다는 점(부가가치세법 제63조)도 함께 적습니다. 직접 만들어 파는 사업(제조업)처럼 간이과세를 적용받지 못할 수 있는 업종이면 '관할 세무서 확인'을 붙입니다. 어느 쪽으로 등록하느냐에 따라 돌려받는 돈이 크게 달라지기 때문입니다. 이 안내는 그 주차 칸에 한 번만 쓰고, 간이과세 납부 비율·4,800만 원 기준 같은 과세 유형 전체 설명은 돈 숫자를 맡은 장의 계산 표 아래에 있으므로 다시 쓰지 않습니다. 공사·설비를 사지 않는 사업(매장 없이 방문·화상으로 하는 일 등)이나 부가세가 면제될 수 있는 사업이면 이 안내를 쓰지 않습니다. 인허가가 없는 업종이면 사업자등록을 첫 유료 판매 전으로 앞당깁니다. 인허가·신고가 필요한 업종이면 돈을 받고 파는 시범 판매나 예약 결제는 신고·등록을 마친 주 뒤에 둡니다. 그 전에는 돈을 받지 않고 관심과 예약 의사만 모읍니다. 신고 전에 팔면 법을 어길 수 있기 때문이며, 이 이유는 이 장에서 한 번 설명합니다. 큰돈이 드는 계약은 견적 합계가 계산 자료의 초기 지출 한도 안일 때만 하는 것으로 쓰고, 견적의 매달 나가는 돈(임대료·관리비 등)이 계산에 쓴 월 고정비를 넘으면 숫자를 다시 계산하는 일을 다음 주에 넣습니다. 한도와 고정비가 모든 계산의 전제라, 넘은 채 계약하면 앞 장의 숫자가 모두 틀리기 때문입니다. 관심 조사 방법(어디서 어떻게, 날짜·수량을 묻는 조사 글, 모을 응답 수와 기간)은 이 장에서 한 번만 정합니다. 하루 시간표 확인(계획한 하루를 준비·판매·정리까지 실제로 돌려 보고 걸린 시간을 재는 일)은 계약 전 주차에 넣습니다. 지금 쓸 수 있는 부엌·작업 공간이나 하루 빌린 공간에서 계획한 하루 양으로 해 보고, 잰 시간이 주당 가능 시간 안에 드는지 봅니다. 계약 뒤에 하루를 처음 돌려 보면 시간이 모자란다는 것을 알아도 이미 보증금과 월세가 묶여 있기 때문입니다. 처리량이 계산의 중심이면, 계약 뒤 문을 열기 전에 실제 장소와 설비로 같은 양을 한 번 더 만들어 봅니다. 집에서 만든 양과 실제 설비에서 만든 양은 다를 수 있기 때문입니다. 시험 조리·하루 시간표 확인의 '끝났다고 볼 기준' 칸은 계산 자료의 본전에서 나온 숫자로 적습니다: 앞 장들이 정한 준비 시간 안에 하루 본전 수량(계산 자료의 '하루 환산' 본전, 없으면 일주일 본전을 영업일로 나눈 값)을 만들 수 있는지(예: 아침 준비 ○시간에 본전 ○개). '해 본다'만 적으면 통과했는지 정할 수 없기 때문입니다. " + GOAL_PERIOD_RULE,
      "3) '## 매달 볼 숫자' — 매달 볼 숫자 3개를 표(숫자 | 목표 | 어디서 세는지)로 쓰고, 목표는 자료의 숫자(목표 경우 월별 판매선 등)에서 가져옵니다. 표 아래에 계획서를 다시 보는 때(매달 마지막 주, 12주가 끝날 때 등)와 계속할지 다시 정하는 선(자료의 중단선)을 씁니다.",
    ].join("\n") : "",
    lengthLine(input, key, roadmap),
  ].filter(Boolean).join("\n");
  return `<business_data>\n${data}\n</business_data>\n<task>\n${task}\n</task>`;
}

/*
 * 분량 줄 — 장 예산은 length-budget.ts 한 곳의 표에서 읽는다(표 · 소제목 · 시스템이 붙이는 블록까지 모두 넣은 글자 수).
 * 예전 '표를 빼고 900~1,500자'는 표와 붙는 블록을 세지 않아 돈 장이 6,148자 · 12주 장이 4,577자가 됐다(2026-12-13).
 * 손님에게는 보이지 않는 작성 안내다.
 */
function lengthLine(input: SectionGenInput, key: string, roadmap: boolean): string {
  const budget = proseBudget(input.planType ?? "", key, [input.financialsMarkdown, input.decisionsMarkdown]);
  const won = (value: number) => value.toLocaleString("ko-KR");
  return [
    `분량: 이 장은 표·소제목을 모두 넣어 ${won(budget.total)}자 안입니다(공백은 하나로 셉니다).`,
    budget.appended ? `그 가운데 시스템이 끝에 붙이는 계산 표·문장이 약 ${won(budget.appended)}자라, 본문은 표를 포함해 ${won(budget.prose)}자 안으로 씁니다.` : "",
    `소제목 ${roadmap ? "3개" : "2~4개"}. 표 칸은 한 줄 안의 짧은 말로 씁니다. 넘치면 저장 전에 줄입니다.`,
  ].filter(Boolean).join(" ");
}

/** 사용자 프롬프트 조립 (테스트에서 직접 확인할 수 있게 공개) */
export function buildUserPrompt(input: SectionGenInput): string {
  if (promptV3(input)) return buildUserPromptV3(input);
  return [
    input.coachContext ? `[공통 사업 정보 — user는 사용자가 알려 준 것, proposal은 AI 제안]\n${input.coachContext}` : "",
    boundedIntakeContext(input.intakeContext),
    input.operatingContext ?? "",
    `챕터: ${input.chapter.title}`,
    `작성할 섹션: ${input.section.title}`,
    `섹션 목적: ${input.section.summary}`,
    input.priorSummary ? `\n[앞서 작성한 섹션 요약]\n${input.priorSummary}` : "",
    "\n[이 섹션 사용자 답변]",
    formatAnswers(input.answers),
    input.financialsMarkdown
      ? [
          "\n[계산된 재무 데이터 — 사용자 입력에 산식을 적용한 확정 수치]",
          input.financialsMarkdown,
          /*
           * 예전에는 표를 '그대로 옮겨 적으라'고 시켰다. 그러면 차트 펜스가
           * '코드펜스 금지' 규칙과 충돌해 AI가 임의로 떨어뜨리는 일이 생겼다.
           * 표·차트는 생성이 끝난 뒤 시스템이 본문 끝에 그대로 붙이므로,
           * AI는 해석만 쓴다.
           */
          "\n위 표와 그래프는 시스템이 본문 끝에 자동으로 붙입니다. 표·수치·그래프를 본문에 옮겨 적지 마세요.",
          "당신은 이 수치가 무엇을 뜻하는지, 어떤 가정 위에 서 있는지, 무엇을 주의해야 하는지 해석만 쓰세요.",
        ].join("\n")
      : "",
    input.financialsReference && !input.financialsMarkdown
      ? [
          "\n[계산된 재무 수치 — 참고용]",
          input.financialsReference,
          "\n이 숫자는 다른 섹션의 재무표에 이미 실려 있습니다.",
          "본문에 표나 그래프로 다시 옮기지 말고, 필요한 값만 문장 속에서 인용하세요.",
        ].join("\n")
      : "",
    formatConflicts(input.conflicts),
    formatContext(input.context, { hasFinancialBlock: Boolean(input.financialsMarkdown || input.financialsReference) }),
    formatEvidence(input.evidence),
    input.coachContext
      ? "\n공통 사업 정보로 실제 사업안 본문을 작성하세요. AI 제안을 쓸 때만 '(제안)'을 붙이고, 이미 정리한 제안을 빈칸으로 되돌리지 마세요."
      : input.evidence?.length
      ? "\n위 사업 정보·답변·시장 근거만 바탕으로, 이 섹션의 본문을 소제목으로 구조화해 작성하세요. 근거 목록에 없는 값은 '추가 정의 필요'로 표기하세요."
      : "\n위 사업 정보와 답변만 근거로, 이 섹션의 본문을 소제목으로 구조화해 작성하세요. 근거 없는 값은 '추가 정의 필요'로 표기하세요.",
    input.priorSummary
      ? "앞서 작성한 섹션과 용어·숫자·전략 방향이 어긋나지 않게 하고, 같은 내용을 그대로 반복하지 말고 이 섹션의 관점에서 이어서 쓰세요."
      : "",
    `${input.chapter.id}/${input.section.id}` === "summary/executive"
      ? "\n이 섹션은 문서의 마지막입니다. 끝에 '## 실행 전 확인 목록'을 하나 만드세요. 앞 섹션들에서 (확인 필요)·(확정 필요)로 남긴 항목과 이 사업을 시작하기 전에 확인할 일을 중복 없이 5~10개로 모으고, 항목마다 어디서 어떻게 확인하는지 한 줄을 붙이세요."
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** 받침 유무로 을/를을 고른다 — "구성을(를)" 같은 기계적 표기를 없앤다. */
function eulReul(word: string): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return "를";
  return (code - 0xac00) % 28 === 0 ? "를" : "을";
}

/** 답변 값을 사람이 읽는 형태로 — yes/no는 예/아니오, 배열은 쉼표로 */
function readableValue(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => readableValue(x)).join(", ");
  const s = String(v);
  if (s === "yes") return "예";
  if (s === "no") return "아니오";
  return s;
}

/**
 * 확정 재무 블록(표+차트)을 본문 끝에 붙인다.
 * AI가 이미 12개월 표를 통째로 옮겨 적었다면(지시 위반) 중복을 피해 붙이지 않는다.
 */
export function appendFinancials(markdown: string, input: Pick<SectionGenInput, "financialsMarkdown" | "decisionsMarkdown">): string {
  const decisions = input.decisionsMarkdown?.trim();
  const withDecisions = decisions ? `${markdown}\n\n${decisions}` : markdown;
  const block = input.financialsMarkdown?.trim();
  if (!block) return withDecisions;
  const aiCopied = markdown.includes("| 1월 |") && markdown.includes("| 12월 |");
  if (aiCopied) return withDecisions;
  return `${withDecisions}\n\n${block}`;
}

/** 키가 없을 때 쓰는 결정론적 폴백 — 답변으로 구조화된 본문을 만든다(데모 동작 보장). */
export function fallbackSection(input: SectionGenInput): string {
  const { section, answers } = input;
  const answered = Object.entries(answers).filter(([, v]) => v != null && v !== "");
  const parts: string[] = [];
  parts.push(`## ${section.title} 개요`);
  parts.push(`이 섹션은 ${section.summary}${eulReul(section.summary)} 다룹니다. 아래 내용은 입력하신 답변을 바탕으로 정리한 초안이며, 근거가 필요한 항목은 '추가 정의 필요'로 표시했습니다.`);
  if (answered.length) {
    parts.push(`## 입력 기반 정리`);
    // 질문 ID(needs_assets)가 아니라 사용자가 본 질문 문구를 항목명으로 쓴다
    const labelOf = new Map(
      questionsForSection(`${input.chapter.id}/${section.id}`, section.title, input.planType)
        .flatMap((g) => g.questions)
        .map((q) => [q.id, q.q] as const),
    );
    const rows = ["| 항목 | 입력 내용 | 상태 |", "| --- | --- | --- |"];
    for (const [k, v] of answered) {
      rows.push(`| ${labelOf.get(k) ?? k} | ${readableValue(v)} | 확인됨 |`);
    }
    parts.push(rows.join("\n")); // 표는 한 블록으로(행 사이 단일 줄바꿈)
  }
  if (input.decisionsMarkdown) parts.push(input.decisionsMarkdown);
  if (input.financialsMarkdown) {
    parts.push(`## 재무 계산`);
    parts.push(input.financialsMarkdown);
  } else if (input.financialsReference) {
    parts.push(`## 참고한 재무 수치`);
    parts.push(input.financialsReference);
  }
  if (input.evidence?.length) {
    parts.push(`### 참고 근거`);
    parts.push(input.evidence.map((e) => `- ${e.sourceName} ${e.metric} ${e.value} (${e.observedAt || "기준일 확인"}) — [원문](${e.sourceUrl})`).join("\n"));
  }
  if (input.conflicts?.length) {
    parts.push(`## 확정 필요 — 답변이 서로 어긋난 부분`);
    parts.push(input.conflicts.map((c) => `- **${c.title}** — ${c.detail}`).join("\n"));
  }
  parts.push(`## 추가 정의 필요 영역`);
  parts.push(`시장 규모, 경쟁사 비교 수치, 고객 검증 데이터 등은 실제 조사·증빙이 연결될 때 확정합니다. 현재 초안에서는 가정으로만 다루며, 제출 전 실제 값으로 교체합니다.`);
  return parts.join("\n\n");
}

/**
 * 섹션 본문(마크다운) 생성.
 *
 * source의 뜻을 셋으로 나눈다 — 예전에는 둘을 뭉뚱그려 사고를 못 봤다.
 *  - ai:       모델이 쓴 본문
 *  - fallback: 키 자체가 없다(로컬 개발). 답변을 표로 정리해 돌려준다
 *  - failed:   키는 있는데 호출이 실패했다. 운영 사고이므로 본문을 만들지 않는다
 *
 * 예전에는 실패해도 fallback을 200으로 돌려줬고, 화면은 그걸 그대로 저장해
 * '완료'로 표시했다. 결제한 사람이 AI가 쓴 글 대신 표를 받고도 알 수 없었다.
 */
/*
 * 섹션 검토가 대조하는 원천 자료 — 작성자가 받은 사업 정보(확정한 사업명 포함)도 함께 준다.
 * 사업 정보는 캐시 때문에 시스템 지시문에만 있어서, 검토는 본문의 확정 상호('망원 골목반찬')를 원천에 없는 말로 보고
 * 디자인의 이름 후보 목록에 맞춰 '상호 미정, 제안 후보: …'로 고쳤다(실제 AI 점검 2026-10-23, 모든 장이 repair_patched).
 */
export function sectionReviewSource(input: SectionGenInput): string {
  const biz = formatBusiness(input.business);
  return [biz ? `[사업 정보]\n${biz}` : "", buildUserPrompt(input)].filter(Boolean).join("\n");
}

/*
 * 장 검토·편집의 원천 자료를 '장마다 같은 앞부분'(사업 정보·대화 요약·설계·업종 자료·운영 자료)과 나머지로 나눈다.
 * 앞부분 끝에 프롬프트 캐시 경계를 둬 같은 계획서의 다음 장부터는 읽기 요금만 낸다(실제 AI 점검 2026-10-27: 검토·편집 cache_read 0, 비용 44%).
 * 장마다 달라지는 첫 자료(이 장 답변·재무·충돌·맥락·시장 근거·앞 장 요약, 또는 장 과제)가 시작하는 곳에서 자른다.
 * 자르는 위치는 비용만 바꾼다 — 이어 붙이면 예전 원천 자료와 글자까지 같다.
 */
const SECTION_SPECIFIC_MARKERS = ["\n<section_answers>", "\n<financials", "\n<conflicts>", "\n<context>", "\n<market_evidence>", "\n<prior_sections>", "\n</business_data>", "\n챕터: "];
export function splitSectionSource(text: string): { shared: string; rest: string } {
  const cut = Math.min(...SECTION_SPECIFIC_MARKERS.map(marker => text.indexOf(marker)).filter(at => at > 0));
  return Number.isFinite(cut) ? { shared: text.slice(0, cut), rest: text.slice(cut) } : { shared: "", rest: text };
}

/** 섹션 검토에서 지적이 남았거나 검토가 실패한 경우를 운영 로그로 남긴다(본문 내용은 남기지 않는다) */
function logSectionReview(event: CoachReviewEvent) {
  if (event === "reviewing" || event === "repairing") return;
  console.info("[section-review]", event);
}

/*
 * 장마다 처음 쓰는 추론 강도. '12주 할 일과 매달 볼 숫자' 장은 처음부터 medium(계획서 품질 Q6) —
 * 실제 AI 재측정(2026-10-29)에서 3번 중 2번이 high로 출력 한도 16,192토큰을 다 써서 잘렸고, 매번 medium 재시도로 겨우 나왔다
 * (한 번에 약 2분 반·600원 낭비). 표 세 개를 정해진 순서로 채우는 장이라 깊은 추론보다 출력 여유가 중요하다. 재시도는 그대로 둔다.
 */
const MEDIUM_FIRST_SECTIONS = new Set(["summary/roadmap"]);
/*
 * 출력 한도 재시도는 항상 한 단계 낮은 추론 강도로(계획서 품질 Q7) — 12주 장은 medium으로 시작해도 한도(12,096)에 걸렸는데
 * 재시도도 medium이라 같은 실패를 되풀이할 수 있었다. high → medium, medium → low.
 */
const LOWER_EFFORT = { high: "medium", medium: "low", low: "low" } as const;
export const retryEffort = (effort: keyof typeof LOWER_EFFORT) => LOWER_EFFORT[effort];
/*
 * 12주 장은 본문 자체가 길다(12주 표·먼저 확인할 가정·매달 볼 숫자·신고 순서·계약 전 확인). 실제 AI 재측정(2026-10-29, 4개 업종)에서
 * medium으로 시작해도 4번 중 3번 출력 한도(12,096)에 걸려 low로 다시 썼다 — 출력 여유를 늘려 처음 한 번에 끝나게 한다(쓴 만큼만 낸다).
 */
const SECTION_MAX_TOKENS_BY: Record<string, number> = { "summary/roadmap": 12_000 };
export function sectionMaxTokens(input: Pick<SectionGenInput, "chapter" | "section">): number {
  return SECTION_MAX_TOKENS_BY[`${input.chapter.id}/${input.section.id}`] ?? SECTION_MAX_TOKENS;
}
export function sectionEffort(input: Pick<SectionGenInput, "coachContext" | "chapter" | "section">): "high" | "medium" {
  return input.coachContext && !MEDIUM_FIRST_SECTIONS.has(`${input.chapter.id}/${input.section.id}`) ? "high" : "medium";
}

export async function generateSection(
  config: LLMConfig | null,
  input: SectionGenInput,
  /** 요청자가 떠나면 모델 호출도 끊는다(선택) — 워크플로 경로는 넘기지 않는다 */
  signal?: AbortSignal,
): Promise<{ markdown: string; source: "ai" | "fallback" | "failed" }> {
  if (!config) {
    return { markdown: fallbackSection(input), source: "fallback" };
  }
  const write = async (effort: "high" | "medium" | "low") => {
    let outputLimit = false;
    const text = await completeText(config, {
      kind: "generate",
      system: sectionSystemPrompt(input),
      user: buildUserPrompt(input),
      maxOutputTokens: sectionMaxTokens(input),
      effort,
      timeoutMs: SECTION_TIMEOUT_MS,
      // 한 플랜당 25번 부른다 — 앞부분을 캐시에 올려 두면 24번은 읽기 요금만 낸다
      cache: true,
      signal,
      onFailure: failure => { if (failure.code === "output_limit") outputLimit = true; },
    });
    return { text, outputLimit };
  };
  const effort = sectionEffort(input);
  let { text, outputLimit } = await write(effort);
  /*
   * 추론이 한도를 다 써서 본문이 잘리면, 추론을 줄여 한 번만 다시 쓴다.
   * 실제 AI 재측정(2026-10-28)에서 '12주 할 일' 장이 16,192토큰을 다 쓰고 잘려 장 하나가 통째로 빠졌다(2차 15,826토큰으로 아슬아슬 통과).
   */
  if (!text && outputLimit && input.coachContext && !signal?.aborted) {
    console.warn("[section] output_limit, retry with lower effort", JSON.stringify({ section: `${input.chapter.id}/${input.section.id}`, effort: retryEffort(effort) }));
    ({ text } = await write(retryEffort(effort)));
  }
  if (!text || text.trim().length < 40) {
    // 키가 있는데 못 받았다 = 사고. 표를 본문인 척 내주지 않는다
    return { markdown: "", source: "failed" };
  }
  const checked = input.coachContext ? await reviewCoachSection(config, splitSectionSource(sectionReviewSource(input)), text.trim(), "markdown", logSectionReview, undefined, { keepUnresolved: true }) : text.trim();
  if (!checked) return { markdown: "", source: "failed" };
  const passed = await passQualityCheck(config, checked, input);
  if (!passed) return { markdown: "", source: "failed" };
  return { markdown: finishSection(await shrinkToBudget(config, input, passed), input), source: "ai" };
}

function qualitySource(input: SectionGenInput): string {
  return [formatAnswers(input.answers), formatBusiness(input.business), input.coachContext, intakeContextEvidence(input.intakeContext), input.operatingContext,
    input.financialsMarkdown, input.financialsReference, input.decisionsMarkdown, formatEvidence(input.evidence), formatContext(input.context), formatConflicts(input.conflicts)].filter(Boolean).join("\n");
}

/**
 * 품질 검사를 통과한 본문을 돌려준다. 걸리면 버리지 않고 걸린 곳만 한 번 고쳐 다시 검사한다(소유자 결정 2026-10-07).
 * 두 번째에도 걸리면 예전처럼 실패 — 근거 없는 숫자가 계획서에 들어가는 일은 없다.
 */
async function passQualityCheck(config: LLMConfig, draft: string, input: SectionGenInput): Promise<string | null> {
  if (validateSectionDraft(draft, input)) return draft;
  const issues = qualityRepairIssues(draft, qualitySource(input), input.priorSections);
  if (!issues.length) return null;
  const patched = await patchSectionIssues(config, splitSectionSource(buildUserPrompt(input)), draft, issues);
  if (!patched || !validateSectionDraft(patched, input)) return null;
  console.info("[section-quality] repaired", JSON.stringify({ section: `${input.chapter.id}/${input.section.id}`, fixed: issues.length }));
  return patched;
}

/*
 * 장 예산(length-budget.ts)을 넘으면 한 번만 줄인다 — 품질 보완과 같은 길(patchSectionIssues: 긴 줄만 짚어 그 자리만 바꾸는 편집).
 * 줄인 글은 숫자 · 근거 링크 · 소제목 · 표 모양(표마다 줄 수 · 칸 수) · 반드시 통과 항목의 말(본전(이익 0원) · 대표 몫 · 시작 자금 항목 · 확인 필요)을
 * 하나라도 잃으면 받지 않고, 더 짧아지지 않거나 품질 검사(validateSectionDraft)에 걸려도 줄이기 전 글을 쓴다.
 * 예산 안이면 부르지 않는다(실제 AI 호출은 넘친 장에서만, 장마다 많아야 한 번).
 * 왜(2026-12-13 망원동 카페 전체 점검): 장 분량을 지시해도 돈 장 · 12주 장이 한도를 넘었고, 검토 · 보완 단계에는 분량을 다시 보는 곳이 없었다.
 */
export async function shrinkToBudget(config: LLMConfig, input: SectionGenInput, draft: string): Promise<string> {
  // 장 예산을 지시문으로 받는 대화형(v3) 계획서만 — 옛 종류는 예산을 듣지 못했으므로 줄이기 호출을 더하지 않는다
  if (!promptV3(input)) return draft;
  const key = `${input.chapter.id}/${input.section.id}`;
  const budget = proseBudget(input.planType ?? "", key, [input.financialsMarkdown, input.decisionsMarkdown]);
  const length = sectionCharCount(draft);
  if (length <= budget.prose) return draft;
  const issues = shrinkIssues(draft, budget.prose);
  if (!issues.length) return draft;
  const patched = await patchSectionIssues(config, splitSectionSource(buildUserPrompt(input)), draft, issues);
  const lost = patched ? essentialsLost(draft, patched) : ["보완 실패"];
  const shorter = patched ? sectionCharCount(patched) : length;
  if (!patched || lost.length || shorter >= length || !validateSectionDraft(patched, input)) {
    console.warn("[section-length] kept", JSON.stringify({ section: key, length, target: budget.prose, shorter, lost }));
    return draft;
  }
  console.info("[section-length] shrunk", JSON.stringify({ section: key, from: length, to: shorter, target: budget.prose }));
  return patched;
}

/** 줄일 곳 — 가장 긴 줄(문단 · 표 줄)부터, 넘친 만큼의 두 배를 덮을 때까지(많아야 8곳). 본문에 한 번만 나오는 줄만 짚는다(편집이 그 자리만 바꾸게) */
export function shrinkIssues(draft: string, target: number): Array<{ quote: string; reason: string }> {
  const length = sectionCharCount(draft), over = length - target;
  if (over <= 0) return [];
  const lines = [...new Set(draft.split("\n").map(line => line.trim()))]
    .filter(line => line.length >= 40 && !/^#/.test(line) && !/^\|(?:\s*:?-{2,}:?\s*\|)+$/.test(line) && !line.startsWith("```") && draft.split(line).length === 2)
    .sort((a, b) => b.length - a.length);
  const picked: string[] = [];
  let covered = 0;
  for (const line of lines) {
    if (picked.length >= 8 || covered >= over * 2) break;
    picked.push(line);
    covered += line.length;
  }
  const ratio = Math.max(0.4, 1 - over / Math.max(covered, 1));
  return picked.map(quote => ({
    quote,
    reason: `이 장은 표를 포함해 ${target.toLocaleString("ko-KR")}자 안이어야 하는데 지금 ${length.toLocaleString("ko-KR")}자로 ${over.toLocaleString("ko-KR")}자 깁니다. 이 줄을 약 ${Math.round(quote.length * ratio)}자로 줄입니다. 숫자·출처 링크·'(제안)'·'(확인 필요)' 표시는 그대로 두고, 다른 장이 계산을 푼 숫자는 숫자만 남기며, 같은 말·꾸밈말·예시를 뺍니다. 표 줄이면 칸 수를 그대로 두고 칸 글만 줄입니다.`,
  }));
}

/* 반드시 통과 항목(품질기준 1장 4·5·7·9·11)이 기대는 말 — 줄이기 전에 있었으면 줄인 뒤에도 있어야 한다 */
const MUST_KEEP = [/본전\(이익 0원\)/, /대표(?:님)?\s*몫/, /보증금/, /권리금/, /인테리어|공사/, /설비|장비|집기/, /초기\s*재고|재료\s*구입|첫\s*재고/, /인허가|사업자\s*등록/, /홍보비|광고비/, /예비비|운영\s*자금/, /확인 필요/, /\(제안\)/];
const numbersOf = (text: string) => new Set((text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(token => token.replace(/,/g, "")).filter(token => token.length > 0));
const tableShapes = (text: string) => {
  const shapes: string[] = [];
  let rows = 0, cols = 0;
  for (const line of `${text}\n`.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) { rows++; cols = trimmed.slice(1, -1).split("|").length; }
    else if (rows) { shapes.push(`${rows}x${cols}`); rows = 0; }
  }
  return shapes.join(",");
};

/** 줄인 글이 잃은 것 — 빈 배열이면 받아도 된다 */
export function essentialsLost(before: string, after: string): string[] {
  const lost: string[] = [];
  const kept = numbersOf(after);
  for (const number of numbersOf(before)) if (!kept.has(number)) lost.push(`숫자 ${number}`);
  for (const url of before.match(/https?:\/\/[^\s)\]]+/g) ?? []) if (!after.includes(url)) lost.push(`링크 ${url}`);
  const headings = (text: string) => text.split("\n").filter(line => /^#{1,4}\s/.test(line.trim())).map(line => line.trim());
  const afterHeadings = new Set(headings(after));
  for (const heading of headings(before)) if (!afterHeadings.has(heading)) lost.push(`소제목 ${heading}`);
  if (tableShapes(before) !== tableShapes(after)) lost.push(`표 모양 ${tableShapes(before)} → ${tableShapes(after)}`);
  for (const pattern of MUST_KEEP) if (pattern.test(before) && !pattern.test(after)) lost.push(`말 ${pattern.source}`);
  return lost;
}

export function validateSectionDraft(markdown: string, input: SectionGenInput): boolean {
  const result = checkDocumentQuality(markdown, qualitySource(input), input.priorSections);
  /*
   * 버리는 이유를 남긴다 — 예전엔 이유 없이 섹션이 실패해 원인을 알 수 없었다
   * (운영 2026-10-07 캠핑 계획서 '가격 전략': AI 작성·검토·보완은 모두 성공했는데 이 검사에서 두 번 버려짐).
   * 본문은 남기지 않고 걸린 규칙과 숫자만 남긴다.
   */
  if (!result.ok) console.warn("[section-quality] rejected", JSON.stringify({ section: `${input.chapter.id}/${input.section.id}`, issues: result.issues.filter(item => item.severity === "error").map(item => ({ code: item.code, detail: item.detail })) }));
  return result.ok;
}

/**
 * 섹션 본문을 조각 단위로 흘려주며 생성한다.
 * 실시간으로 써지는 모습을 보여주기 위한 것으로, 최종 결과는 generateSection과 같다.
 */
export async function streamSection(
  config: LLMConfig | null,
  input: SectionGenInput,
  onDelta: (chunk: string) => void,
  /** 보는 사람이 떠나면 모델 호출도 끊는다 — 안 끊으면 출력 토큰이 그대로 실비다 */
  signal?: AbortSignal,
): Promise<{ markdown: string; source: "ai" | "fallback" | "failed" }> {
  if (!config) return { markdown: fallbackSection(input), source: "fallback" };
  const text = await streamText(
    config,
    {
      kind: "generate",
      system: sectionSystemPrompt(input),
      user: buildUserPrompt(input),
      maxOutputTokens: SECTION_MAX_TOKENS,
      effort: "medium",
      timeoutMs: SECTION_TIMEOUT_MS,
      cache: true,
      signal,
    },
    onDelta,
  );
  if (!text || text.trim().length < 40) return { markdown: "", source: "failed" };
  const checked = input.coachContext ? await reviewCoachSection(config, splitSectionSource(sectionReviewSource(input)), text.trim(), "markdown", logSectionReview, undefined, { keepUnresolved: true }) : text.trim();
  const passed = checked ? await passQualityCheck(config, checked, input) : null;
  if (!passed) return { markdown: "", source: "failed" };
  /*
   * 스트리밍 화면에는 재무 블록이 델타로 흐르지 않지만, 최종 저장본에는 붙는다.
   * 클라이언트는 마지막 done 페이로드의 markdown/html로 갈아끼우므로 문제없다.
   */
  return { markdown: finishSection(await shrinkToBudget(config, input, passed), input), source: "ai" };
}
