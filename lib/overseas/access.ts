import { hashIdentityToken, userProjectToken } from "../identity-tokens";
import { isEditorPreviewAccount } from "../landing/editor-preview";
import { INTAKE_KEY, type IntakeState } from "../plan-builder/intake-types";
import type { ServerPlan } from "../plan-builder/plan-server-store";
import { cleanCountry, type CountryRead } from "./country-reader";
import { overseasEnabled } from "./switch";

/*
 * 해외 사업 나라 칸의 문지기 — 저장할 때 한 번, 계획서를 쓸 때 한 번 더(규칙 시험: scripts/overseas-business.test.ts 5).
 *  - 공개 저장 길(POST /api/plan/chat · intakeCommandSchema)은 나라를 받지 않는다. 나라는 서버 안 읽기(app/api/plan/chat/understand)만
 *    saveIntakeCommand 의 options.country 로 넘긴다.
 *  - 저장 쪽(acceptCountry): 스위치 + 운영자 메일 + 그 계정의 사업(ownerHash 짝) + 저장된 사업 문장에서 근거가 지명 · 사업하는 곳(cleanCountry).
 *    통과하면 누가 확인했는지(countryBy = 계정 번호)를 같이 저장한다.
 *  - 계획서 쓰는 쪽(verifiedCountryAnswers): countryBy 계정이 지금도 운영자 메일이고 그 사업의 주인이며 스위치가 켜져 있을 때만 나라 칸을 쓴다.
 *    아니면 나라 칸을 뺀 답으로(=한국 길) 쓴다. 저장된 값은 건드리지 않는다.
 */
export type CountryClaim = { read: CountryRead; userId: string | null; email: string | null };
type Env = Record<string, string | undefined>;

/** 이 계정 번호가 이 사업 주인(ownerHash)인가 — 계정 프로젝트 비밀키로 만든 값이라 바깥에서 맞출 수 없다 */
function ownsPlan(userId: string, ownerHash: string): boolean {
  try { return hashIdentityToken(userProjectToken(userId)) === ownerHash; } catch { return false; }
}

/** 저장 쪽 다시 검사 — 통과하면 저장할 값, 아니면 null(나라 칸 없음 = 한국) */
export function acceptCountry(claim: CountryClaim | undefined, context: { ownerHash: string; businessText: string | undefined }, env: Env = process.env): { country: CountryRead["code"]; countryQuote: string; countryBy: string } | null {
  if (!claim || !overseasEnabled(env) || !claim.userId || !isEditorPreviewAccount(claim.email) || !ownsPlan(claim.userId, context.ownerHash)) return null;
  const text = context.businessText?.trim();
  if (!text) return null;
  const read = cleanCountry({ country: claim.read?.code, countryQuote: claim.read?.quote }, text);
  return read ? { country: read.code, countryQuote: read.quote, countryBy: claim.userId } : null;
}

const intakeOf = (answers: ServerPlan["answers"]) => (answers[INTAKE_KEY] as { state?: Partial<IntakeState> } | undefined)?.state;

/** 저장된 나라 칸의 확인한 계정 번호 — 나라 칸이 없으면 null */
export function storedCountryBy(answers: ServerPlan["answers"]): string | null {
  const intake = intakeOf(answers);
  return intake?.country && typeof intake.countryBy === "string" && intake.countryBy ? intake.countryBy : null;
}

/** 나라 칸을 뺀 답(사본) */
function withoutCountry(answers: ServerPlan["answers"]): ServerPlan["answers"] {
  const holder = answers[INTAKE_KEY] as { state?: Partial<IntakeState> } | undefined;
  if (!holder?.state) return answers;
  const state = { ...holder.state };
  delete state.country; delete state.countryQuote; delete state.countryBy;
  return { ...answers, [INTAKE_KEY]: { ...holder, state } };
}

/** 계획서 쓰는 쪽 다시 검사 — 나라 칸이 없으면 같은 객체 그대로(한국 사업은 예전 그대로), 확인되면 그대로, 아니면 나라 칸을 뺀 사본 */
export function verifiedCountryAnswers(answers: ServerPlan["answers"], ownerHash: string, email: string | null, env: Env = process.env): ServerPlan["answers"] {
  const intake = intakeOf(answers);
  if (!intake || (intake.country === undefined && intake.countryQuote === undefined && intake.countryBy === undefined)) return answers;
  const by = storedCountryBy(answers);
  return by && overseasEnabled(env) && isEditorPreviewAccount(email) && ownsPlan(by, ownerHash) ? answers : withoutCountry(answers);
}
