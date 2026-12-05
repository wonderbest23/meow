import { z } from "zod";
import { INTAKE_ACTIONS } from "./intake-types";
import { COUNTRY_CODES } from "../overseas/countries";
import { resourceContextSchema, resourceLimitsSchema, resourceQuoteSchema } from "./intake-candidate-resources";

// Shared with draft restoration; deliberately contains no server or credential imports.
export const intakeCommandSchema = z.object({
  action: z.enum(INTAKE_ACTIONS),
  planId: z.string().min(1).max(60).optional(), revision: z.number().int().nonnegative().default(0), requestId: z.string().uuid(),
  /* 예전 화면(배포 직후 열려 있던 창 · 기기에 남은 보내기 대기)이 싣던 대화 방식 — 거절하지 않고 받기만 한다. 대화 방식은 하나뿐이다(2026-12-04) */
  depth: z.string().max(10).optional(),
  understood: z.array(z.object({ questionId: z.string().max(100), value: z.union([z.string().max(1200), z.number().finite(), z.array(z.string().max(200)).max(12)]), quote: z.string().max(200).optional() }).strict()).max(16).optional(),
  country: z.object({ code: z.enum(COUNTRY_CODES).exclude(["KR"]), quote: z.string().trim().min(1).max(60) }).strict().optional(),
  guessed: z.array(z.object({ questionId: z.string().max(100), value: z.union([z.string().max(1200), z.number().finite(), z.array(z.string().max(200)).max(12)]) }).strict()).max(16).optional(),
  read: z.object({ answers: z.array(z.object({ questionId: z.string().max(100), value: z.union([z.string().max(1200), z.number().finite(), z.array(z.string().max(200)).max(12)]), quote: z.string().max(1200) }).strict()).max(16), operatingDays: z.object({ days: z.number().int().min(1).max(7), quote: z.string().max(1200) }).strict().optional(), unknown: z.array(z.string().max(100)).max(16), doubted: z.array(z.string().max(100)).max(16).optional() }).strict().optional(),
  mode: z.enum(["exploring", "startup", "operating"]).optional(), questionId: z.string().max(100).optional(),
  value: z.union([z.string().max(1200), z.number().finite(), z.array(z.string().max(200)).max(12), z.null()]).optional(),
  unknown: z.boolean().optional(), confirmed: z.boolean().optional(), ksic: z.string().regex(/^\d{5}$/).optional(), message: z.string().trim().max(8000).optional(),
  noteIntent: z.enum(["memo", "question"]).optional(),
  resourceLimits: resourceLimitsSchema.optional(), resourceContext: resourceContextSchema.optional(), resourceQuote: resourceQuoteSchema.optional(),
  structure: z.object({ payer: z.enum(["b2c", "b2b", "b2g", "mixed"]).optional(), offering: z.enum(["goods", "service", "software", "space", "content", "mixed"]).optional(), revenue: z.enum(["per_unit", "per_hour", "subscription", "rental", "commission", "project", "advertising", "freemium", "lead_fee", "listing_fee", "mixed"]).optional(), sides: z.enum(["one", "two"]).optional(), delivery: z.enum(["store", "visit", "online", "delivery", "production", "mixed"]).optional(), license: z.enum(["none", "registration", "permit", "professional", "varies"]).optional() }).strict().optional(),
  candidateIds: z.array(z.string().max(160)).max(24).optional(), rejectIds: z.array(z.string().max(160)).max(24).optional(), overwriteIds: z.array(z.string().max(160)).max(24).optional(),
}).strict().refine(command => command.action !== "structure" || !!command.structure && Object.values(command.structure).some(value => value !== undefined), { message: "바꿀 사업 구조 항목을 골라 주세요", path: ["structure"] }).refine(c => c.action !== "resources" || !!c.resourceQuote || !!c.resourceContext || !!c.resourceLimits && Object.keys(c.resourceLimits).length > 0, { message: "변경할 자원 조건을 입력해 주세요" });
