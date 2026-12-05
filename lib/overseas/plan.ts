import type { CoachState } from "../plan-builder/coach";
import { monthlyVolumeFromCapacity } from "../plan-builder/coach-feasibility";
import { calculateFinancials, financialsToMarkdown, financialsToReference } from "../plan-builder/financials";
import { INTAKE_KEY, type IntakeState } from "../plan-builder/intake-types";
import type { ServerPlan } from "../plan-builder/plan-server-store";
import { ABROAD_CAUTION, OFFICES, OFFICE_KIND_LABEL } from "../agent/offices";
import { COUNTRIES, isCountryCode, LICENCE_TYPE_LABEL, type CountryRow, type LicenceType } from "./countries";
import { formatMoney, parseLocalAmount } from "./money";
import { overseasEnabled } from "./switch";

/*
 * 해외 사업 계획서 — 나라 자료표(countries.ts)만 근거로 돈 · 세금 · 등록 · 인허가 칸을 만든다.
 *  - 돈: 그 나라 통화로 코드가 계산한다(calculateFinancials). 한국 부가세 · 간이과세를 넣은 한국 돈 장(cashflow-scenarios)은 쓰지 않는다.
 *    손님이 직접 답한 값(basis 'user')만 쓴다 — 업종 기준값 · AI 짐작은 원 단위로 만든 숫자라 다른 나라 돈으로 쓰면 틀린다(그 칸은 '확인 필요').
 *  - 세금 · 등록 · 인허가: 표의 known 칸만 사실로, unknown 칸은 '확인 필요'로. 출처 주소와 확인한 날을 줄마다 붙인다.
 *  - 실행: 자동화 없이 안내만 — 공식 절차 링크와 해외 가상 주소 · 법인 설립 대행 비교(lib/agent/offices.ts) 연결.
 * 나라 칸이 없거나 한국이거나 스위치가 꺼져 있거나 운영자 확인 표시(countryBy — 저장 쪽 acceptCountry 가 넣는다)가 없으면 planCountry 가 null — 부르는 쪽은 예전 길을 그대로 탄다.
 * 계획서를 쓰는 쪽은 이 함수 앞에서 운영자를 한 번 더 확인한다(lib/overseas/access-server.ts overseasAnswersFor).
 */
export function planCountry(answers: ServerPlan["answers"], env: Record<string, string | undefined> = process.env): CountryRow | null {
  if (!overseasEnabled(env)) return null;
  const intake = (answers[INTAKE_KEY] as { state?: Partial<IntakeState> } | undefined)?.state;
  const code: unknown = intake?.country;
  return isCountryCode(code) && code !== "KR" && typeof intake?.countryBy === "string" && !!intake.countryBy ? COUNTRIES[code] : null;
}

/** 업종(intake.sector)과 판매 경로로 인허가 갈래를 고른다 */
export function licenceTypeFor(sector: string | undefined, coach?: Pick<CoachState, "fields">): LicenceType {
  if (sector === "food_beverage") return "food";
  if (sector === "education") return "education";
  const text = (coach?.fields ?? []).filter(field => ["business", "offer", "channel"].includes(field.key)).map(field => field.value).join(" ");
  if (/미용|네일|피부|속눈썹|헤어|왁싱/.test(text)) return "beauty";
  if (sector === "retail_commerce" && /온라인|스토어|쇼핑몰|아마존|쇼피|라자다|쇼피파이|인스타|online|shop/i.test(text)) return "online-sales";
  return "other";
}

type Money = { price?: number; unitCost?: number; cost?: number; volume?: number; capacityNote?: string };
const MONEY_LABEL = { price: "판매가", unitCost: "한 건당 비용", cost: "월 고정비" } as const;

/** 손님이 직접 답한 돈 칸만 그 나라 통화로 읽는다 */
export function overseasMoney(coach: Pick<CoachState, "fields">, row: CountryRow): Money {
  const user = (key: string) => coach.fields.find(field => field.key === key && field.basis === "user")?.value;
  const amount = (key: keyof typeof MONEY_LABEL) => parseLocalAmount(user(key), row.currency.code);
  const out: Money = { price: amount("price"), unitCost: amount("unitCost"), cost: amount("cost") };
  const rawVolume = user("volume") ?? "";
  if (/^[\d,]+$/.test(rawVolume)) out.volume = Number(rawVolume.replace(/,/g, ""));
  else {
    const capacity = monthlyVolumeFromCapacity(coach.fields.find(field => field.key === "capacity")?.value);
    if (capacity && capacity.volume > 0) { out.volume = capacity.volume; out.capacityNote = capacity.note; }
  }
  return out;
}

function missingMoney(money: Money): string[] {
  return (Object.keys(MONEY_LABEL) as Array<keyof typeof MONEY_LABEL>).filter(key => money[key] == null).map(key => MONEY_LABEL[key]);
}

const currencyLine = (row: CountryRow) => `통화: ${row.currency.nameKo}(${row.currency.code}). 모든 금액은 이 통화이고 코드가 계산했습니다.`;

/** 돈 장의 표(그 나라 통화) — 세 값이 없으면 숫자 없이 무엇을 확인할지만 */
export function overseasFinancialTable(coach: Pick<CoachState, "fields">, row: CountryRow): string {
  const money = overseasMoney(coach, row);
  const missing = missingMoney(money);
  const fmt = (n: number) => formatMoney(n, row.currency.code);
  if (missing.length) return [`### ${row.nameKo} 사업의 돈 계산`, currencyLine(row), `아직 ${row.currency.nameKo}로 정해지지 않은 값: ${missing.join(", ")}(확인 필요). 이 값이 정해지면 본전과 12개월 표를 계산합니다. 정하지 않은 비용은 0이 아닙니다.`].join("\n\n");
  const result = calculateFinancials({ unitPrice: money.price!, unitVariableCost: money.unitCost!, monthlyFixedCost: money.cost!, ...(money.volume ? { startingVolume: money.volume } : {}), monthlyGrowthPct: 0 });
  const taxes = row.taxes.filter(tax => tax.status === "known" && tax.rate != null).map(tax => `${tax.name} ${tax.rate}%`).join(", ");
  return [
    `### ${row.nameKo} 사업의 돈 계산`,
    currencyLine(row),
    financialsToMarkdown(result, { growthLabel: null, growthPct: 0, charts: false }, fmt),
    money.capacityNote ? `판매량 기준: ${money.capacityNote}(감당할 수 있는 최대치라 실제 판매가 적으면 이익도 줄어듭니다).` : !money.volume ? "판매량을 아직 정하지 않아 12개월 표는 넣지 않았습니다." : "",
    `세금은 이 표에서 빼지 않았습니다${taxes ? `(표준 세율: ${taxes} — 아래 '${row.nameKo} 등록 · 세금 · 인허가' 참고)` : ""}.`,
  ].filter(Boolean).join("\n\n");
}

/** 다른 장에 넘기는 돈 참고(그 나라 통화) */
export function overseasFinancialReference(coach: Pick<CoachState, "fields">, row: CountryRow): string {
  const money = overseasMoney(coach, row);
  const missing = missingMoney(money);
  if (missing.length) return `${currencyLine(row)}\n아직 정하지 않은 값: ${missing.join(", ")}(확인 필요). 금액을 짐작해 쓰지 않습니다.`;
  const result = calculateFinancials({ unitPrice: money.price!, unitVariableCost: money.unitCost!, monthlyFixedCost: money.cost!, ...(money.volume ? { startingVolume: money.volume } : {}), monthlyGrowthPct: 0 });
  return `계획 시나리오 계산(실적 아님). ${currencyLine(row)}\n${financialsToReference(result, n => formatMoney(n, row.currency.code))}`;
}

/** 장 작성 자료(<country>) — 지시문 글이 아니라 표에서 만든 자료와, 한국 규칙을 쓰지 말라는 한 줄 */
export function countryContextBlock(row: CountryRow, licence: LicenceType): string {
  const known = row.taxes.filter(tax => tax.status === "known").map(tax => `- ${tax.name}: 표준 ${tax.rate}%${tax.note ? ` (${tax.note})` : ""} — 출처 ${tax.sourceName} ${tax.sourceUrl} (${tax.asOf} 확인)`);
  const unknownTaxes = row.taxes.filter(tax => tax.status === "unknown").map(tax => `- ${tax.name}: 확인 필요${tax.note ? ` — ${tax.note}` : ""}`);
  const permit = row.licences[licence];
  return [
    `이 사업은 ${row.nameKo}에서 합니다. 금액은 모두 ${row.currency.nameKo}(${row.currency.code})이고, 계산 자료(<financials>)의 금액만 씁니다. 원(KRW)으로 바꾸거나 새 금액을 만들지 않습니다.`,
    "공통 사업 정보(coach)의 금액 가운데 AI 제안(proposal) 값은 한국 원 기준값이라 이 사업에 쓰지 않습니다. 대표님이 직접 답한 값과 계산 자료만 씁니다.",
    `한국의 부가세 · 간이과세 · 사업자등록 · 홈택스 · 시 · 군 · 구청 영업신고 안내는 이 사업에 맞지 않으므로 쓰지 않습니다. 세금 · 등록 · 인허가는 아래 자료만 쓰고, 자료에 없는 세율 · 기관 · 기한은 만들지 않고 '현지 확인 필요'로 씁니다.`,
    `등록: ${row.registration.authority} (${row.registration.url})`,
    ...row.registration.steps.map(step => `- ${step.status === "known" ? step.text : `확인 필요: ${step.text}`}`),
    "세금:", ...known, ...unknownTaxes,
    `인허가(${LICENCE_TYPE_LABEL[licence]}): ${permit.status === "known" ? permit.text : `확인 필요 — ${permit.text}`}`,
    "세금 · 등록 · 인허가 표와 출처는 시스템이 실행 장 끝에 붙이므로 본문에 표로 다시 옮기지 않습니다.",
  ].join("\n");
}

/** 표를 붙일 장 — 실행 장(12주 할 일)이 있으면 그 장, 없으면 마지막 요약 장 */
export function regulationOwner(presentKeys: ReadonlySet<string>): string | null {
  return ["summary/roadmap", "summary/executive"].find(key => presentKeys.has(key)) ?? null;
}

const stale = (recheckBy: string, today: string) => today > recheckBy;
const link = (name: string, url: string) => `[${name}](${url})`;

/** 실행 장 끝에 붙이는 표 — 표에서만 만든다(AI 글 아님) */
export function countryRegulationMarkdown(row: CountryRow, licence: LicenceType, today = new Date().toISOString().slice(0, 10)): string {
  const permit = row.licences[licence];
  const recheck = stale(row.recheckBy, today) ? " · 다시 확인 필요" : "";
  const taxRows = row.taxes.map(tax => `| ${tax.name} | ${tax.status === "known" ? `${tax.rate}%` : "확인 필요"} | ${tax.note ?? ""} | ${tax.status === "known" && tax.sourceUrl ? `${link(tax.sourceName ?? "출처", tax.sourceUrl)} (${tax.asOf})` : "—"} |`);
  const steps = row.registration.steps.map((step, index) => `${index + 1}. ${step.status === "known" ? `${step.text} — ${link(step.sourceName, step.sourceUrl)} (${step.asOf})` : `확인 필요: ${step.text}`}`);
  const agents = OFFICES.filter(office => office.country === row.code);
  const kinds = [...new Set(agents.map(office => OFFICE_KIND_LABEL[office.kind]))];
  return [
    `## ${row.nameKo} 등록 · 세금 · 인허가`,
    `아래는 ${row.nameKo} 정부 누리집 원문으로 확인한 자료입니다(${row.asOf} 기준${recheck}). 세법과 절차는 바뀔 수 있으니 시작 전에 현지 기관 · 세무 전문가에게 꼭 확인하세요.`,
    `### 등록 순서 — ${row.registration.authority}`,
    steps.join("\n"),
    `공식 안내: ${link(row.registration.authority, row.registration.url)}`,
    "### 세금",
    ["| 세금 | 표준 세율 | 단서 | 출처(확인한 날) |", "| --- | ---: | --- | --- |", ...taxRows].join("\n"),
    `### 인허가 — ${LICENCE_TYPE_LABEL[licence]}`,
    permit.status === "known" ? `${permit.text} — ${link(permit.sourceName, permit.sourceUrl)} (${permit.asOf})` : `확인 필요: ${permit.text}`,
    "### 실행",
    `오늘창업은 ${row.nameKo} 정부 누리집을 대신 눌러 신청하지 않습니다. 위 공식 안내 링크에서 대표님이 직접 진행하세요.`,
    agents.length ? `${row.nameKo} ${kinds.join(" · ")} 업체 ${agents.length}곳을 오늘창업 '사무실 주소 찾기'(/plan/agent/offices)에서 같은 기준으로 비교할 수 있어요.` : "",
    `${ABROAD_CAUTION.text} — ${ABROAD_CAUTION.sources.map((url, index) => link(`근거 ${index + 1}`, url)).join(" · ")}`,
  ].filter(Boolean).join("\n\n");
}

/** 저장할 본문에 표를 붙인다 — 표가 없으면(한국 사업) 본문을 그대로 돌려준다 */
export function withCountryBlock(markdown: string, block: string | undefined): string {
  return block ? `${markdown}\n\n${block}` : markdown;
}
