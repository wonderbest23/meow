import { fail, ok, type ActionTable, type DocStore, type ScreenField, type ScreenSection } from "../system-actions/core";
import type { Envelope } from "../agent/vault-sealed/crypto";

/*
 * 금고의 주소 · 전화번호 · 카드 줄 — 참고 앱 동작 이름 · 값 그대로(앱 코드: defpackage/dha.java 101~105행
 *   vault_put_address · vault_delete_address · vault_put_phone · vault_delete_phone · vault_delete_payment_card, 값 이름은 명세 05 의 7장 H).
 *   주소  vault_put_address(name, label!, recipient, line1, line2, city, state, postal_code, country)   지우기 vault_delete_address(name!)
 *   전화  vault_put_phone(name, label!, number!)                                                        지우기 vault_delete_phone(name!)
 *   카드  vault_delete_payment_card(name!) — 구현(다른 길): 카드 번호 · 유효기간 · CVC 는 받지 않는다(실제 돈 · 결제 정보 금지).
 *         카드 줄은 '이름 · 카드사 · 끝 4자리' 메모만(vault_put_payment_card_hint) — 대행이 '어느 카드로 할지'를 물을 때 고르는 이름표
 * 내용은 줄마다 봉인한다(AES-256-GCM 봉투 · 열쇠 PROFILE_VAULT_KEY — lib/agent/vault-sealed/crypto.ts 를 그대로 쓴다). 저장에는 이름표 · 가린 힌트 · 암호문만.
 * name 은 줄 이름(같은 이름으로 다시 넣으면 고친다). 없으면 label 에서 만든다. 한 사람당 종류마다 20줄까지.
 */
export const VAULT_INFO_ACTIONS = ["vault_put_address", "vault_delete_address", "vault_put_phone", "vault_delete_phone", "vault_delete_payment_card", "vault_put_payment_card_hint"] as const;
export type VaultInfoKind = "address" | "phone" | "payment_card";
export type VaultInfoItem = { name: string; kind: VaultInfoKind; label: string; hint: string; envelope: Envelope; updatedAt: string };
export type VaultInfoDoc = { items: VaultInfoItem[] };
export const VAULT_INFO_PER_KIND = 20;

export const freshVaultInfo = (): VaultInfoDoc => ({ items: [] });
export function normalizeVaultInfo(raw: unknown): VaultInfoDoc {
  const items = raw && typeof raw === "object" && Array.isArray((raw as VaultInfoDoc).items) ? (raw as VaultInfoDoc).items : [];
  return { items: items.filter((item) => item && typeof item.name === "string" && ["address", "phone", "payment_card"].includes(item.kind) && item.envelope && typeof item.envelope.ciphertext === "string") };
}

export type Sealer = { seal(kind: VaultInfoKind, name: string, plain: string): Promise<Envelope>; open(kind: VaultInfoKind, name: string, envelope: Envelope): Promise<string> };
export type VaultInfoCtx = { owner: string; now: Date; store: DocStore<VaultInfoDoc>; sealer: Sealer };

const slug = (label: string) => label.toLowerCase().replace(/[^0-9a-z가-힣]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
const digits = (value: string) => value.replace(/\D/g, "");
/** 전화 힌트 — 끝 4자리만(나머지는 가린다) */
export const phoneHint = (number: string) => { const d = digits(number); return d.length >= 4 ? `•••• ${d.slice(-4)}` : "••••"; };
/** 주소 힌트 — 시 · 도 + 우편번호 앞 3자리만 */
export const addressHint = (city?: string, postal?: string) => [city ?? "", postal ? `${digits(postal).slice(0, 3)}••` : ""].filter(Boolean).join(" ") || "주소";

async function put(ctx: VaultInfoCtx, kind: VaultInfoKind, name: string | undefined, label: string, hint: string, plain: Record<string, unknown>) {
  const doc = await ctx.store.read(ctx.owner);
  const key = name ?? slug(label);
  const others = doc.items.filter((item) => !(item.kind === kind && item.name === key));
  if (others.filter((item) => item.kind === kind).length >= VAULT_INFO_PER_KIND) return fail("VAULT_FULL", `${VAULT_INFO_PER_KIND}개까지 넣을 수 있어요. 안 쓰는 줄을 먼저 지워 주세요.`);
  const envelope = await ctx.sealer.seal(kind, key, JSON.stringify(plain));
  await ctx.store.write(ctx.owner, { items: [...others, { name: key, kind, label, hint, envelope, updatedAt: ctx.now.toISOString() }] });
  return ok(`'${label}'을(를) 금고에 넣었어요.`, { name: key });
}
async function remove(ctx: VaultInfoCtx, kind: VaultInfoKind, name: string) {
  const doc = await ctx.store.read(ctx.owner);
  const kept = doc.items.filter((item) => !(item.kind === kind && item.name === name));
  if (kept.length === doc.items.length) return fail("NOT_FOUND", "이미 지워졌거나 없는 줄이에요.");
  await ctx.store.write(ctx.owner, { items: kept });
  return ok("지웠어요.");
}

const NAME = { kind: "text", max: 40, pattern: /^[0-9a-z가-힣-]+$/ } as const;
export const VAULT_INFO_TABLE: ActionTable<VaultInfoCtx> = {
  vault_put_address: {
    params: { name: NAME, label: { kind: "text", max: 30, required: true }, recipient: { kind: "text", max: 40 }, line1: { kind: "text", max: 120 }, line2: { kind: "text", max: 120 }, city: { kind: "text", max: 40 }, state: { kind: "text", max: 40 }, postal_code: { kind: "text", max: 10, pattern: /^[0-9A-Za-z -]+$/ }, country: { kind: "text", max: 2, pattern: /^[A-Z]{2}$/ } },
    run: (v, ctx) => put(ctx, "address", v.name as string | undefined, v.label as string, addressHint(v.city as string | undefined, v.postal_code as string | undefined),
      { recipient: v.recipient ?? null, line1: v.line1 ?? null, line2: v.line2 ?? null, city: v.city ?? null, state: v.state ?? null, postal_code: v.postal_code ?? null, country: v.country ?? "KR" }),
  },
  vault_delete_address: { params: { name: { ...NAME, required: true } }, run: (v, ctx) => remove(ctx, "address", v.name as string) },
  vault_put_phone: {
    params: { name: NAME, label: { kind: "text", max: 30, required: true }, number: { kind: "text", max: 20, required: true, pattern: /^\+?[0-9 -]{7,20}$/ } },
    run: (v, ctx) => put(ctx, "phone", v.name as string | undefined, v.label as string, phoneHint(v.number as string), { number: digits(v.number as string) }),
  },
  vault_delete_phone: { params: { name: { ...NAME, required: true } }, run: (v, ctx) => remove(ctx, "phone", v.name as string) },
  vault_delete_payment_card: { params: { name: { ...NAME, required: true } }, run: (v, ctx) => remove(ctx, "payment_card", v.name as string) },
  vault_put_payment_card_hint: {
    // 카드 번호 칸은 없다 — 끝 4자리만(4자리 숫자가 아니면 거절). 다른 값(번호 · 유효기간 · CVC)은 값 표에 없어 버려진다
    params: { name: NAME, label: { kind: "text", max: 30, required: true }, issuer: { kind: "text", max: 20 }, last4: { kind: "text", max: 4, required: true, pattern: /^[0-9]{4}$/ } },
    run: (v, ctx) => put(ctx, "payment_card", v.name as string | undefined, v.label as string, `${v.issuer ? `${v.issuer} ` : ""}•••• ${v.last4}`, { issuer: v.issuer ?? null, last4: v.last4 }),
  },
};

const KIND_TITLE: Record<VaultInfoKind, string> = { address: "주소", phone: "전화번호", payment_card: "카드 이름표" };
const DELETE: Record<VaultInfoKind, string> = { address: "vault_delete_address", phone: "vault_delete_phone", payment_card: "vault_delete_payment_card" };
const ADD: Record<VaultInfoKind, { action: string; fields: ScreenField[] }> = {
  address: { action: "vault_put_address", fields: [{ name: "label", label: "이름(예: 집 · 가게)", required: true, max: 30 }, { name: "recipient", label: "받는 사람", max: 40 }, { name: "line1", label: "주소", max: 120 }, { name: "line2", label: "상세 주소", max: 120 }, { name: "city", label: "시 · 도", max: 40 }, { name: "postal_code", label: "우편번호", type: "tel", max: 10 }] },
  phone: { action: "vault_put_phone", fields: [{ name: "label", label: "이름(예: 가게 전화)", required: true, max: 30 }, { name: "number", label: "번호", type: "tel", required: true, max: 20 }] },
  payment_card: { action: "vault_put_payment_card_hint", fields: [{ name: "label", label: "이름(예: 사업자 카드)", required: true, max: 30 }, { name: "issuer", label: "카드사", max: 20 }, { name: "last4", label: "끝 4자리", type: "tel", required: true, max: 4 }] },
};

export function vaultInfoScreen(doc: VaultInfoDoc): ScreenSection[] {
  return (["address", "phone", "payment_card"] as const).map((kind) => ({
    id: kind, title: KIND_TITLE[kind], empty: "아직 넣은 것이 없어요.",
    rows: doc.items.filter((item) => item.kind === kind).sort((a, b) => a.label.localeCompare(b.label, "ko")).map((item) => ({
      id: item.name, label: item.label, value: item.hint,
      buttons: [{ label: "지우기", action: DELETE[kind], params: { name: item.name }, danger: true, confirm: `'${item.label}'을(를) 지울까요?` }],
    })),
    buttons: [{ label: `${KIND_TITLE[kind]} 넣기`, action: ADD[kind].action, fields: ADD[kind].fields }],
  }));
}
