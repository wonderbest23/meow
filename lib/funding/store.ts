import type { SupabaseClient } from "@supabase/supabase-js";
import type { Envelope } from "../agent/vault-sealed/crypto";
import type { SealedBillkey, SealedPayoutAccount } from "./billkey-vault";
import type { Campaign, CampaignStatus, Payout, PayoutStage, Pledge, PledgeStatus, Reward, Seller } from "./domain";

/*
 * 펀딩 저장소 — 표 일곱(supabase/migrations/20261208145012_funding.sql, 사장님 OK 뒤 적용). 서비스 역할로만 닿는다.
 *   funding_campaigns · funding_rewards · funding_pledges · funding_billkeys(빌링키 봉투 — 평문 칸 없음) · funding_payout_accounts(창업자 정산 계좌 봉투 — 평문 칸 없음)
 *   funding_payouts(모집마다 1차 · 2차 두 줄) · funding_events(돈 · 상태 사건 기록 — 카드 · 빌링키 · 계좌 없음)
 * 메모리 구현(시험 · 합성 미리보기)과 Supabase 구현(운영)이 같은 모양(lib/connect/store.ts 와 같은 방식).
 * 표가 없으면(운영 미적용) available() 이 false → 기능이 꺼진 것으로 읽는다(lib/funding/server.ts).
 * 상태를 바꾸는 쓰기는 모두 '지금 상태가 이것일 때만'(조건부) — 두 번 마감 처리 · 두 번 누름에도 한 번만 바뀐다.
 */
export const T = {
  campaigns: "funding_campaigns", rewards: "funding_rewards", pledges: "funding_pledges",
  billkeys: "funding_billkeys", accounts: "funding_payout_accounts", payouts: "funding_payouts", events: "funding_events",
} as const;
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export type FundingActor = "owner" | "backer" | "operator" | "system";
export type FundingEvent = { campaignId: string | null; pledgeId: string | null; actor: FundingActor; action: string; result: "ok" | "error" | "blocked"; code?: string };

export interface FundingStore {
  available(): Promise<boolean>;
  insertCampaign(campaign: Campaign): Promise<void>;
  getCampaign(id: string): Promise<Campaign | null>;
  listCampaignsByOwner(ownerHash: string): Promise<Campaign[]>;
  listCampaignsByStatus(statuses: readonly CampaignStatus[]): Promise<Campaign[]>;
  /** 초안 글 저장(보상 통째로 바꿈) — 지금 상태가 draft 일 때만 */
  saveDraft(campaign: Campaign): Promise<boolean>;
  /** 상태 바꾸기 — 지금 상태가 from 중 하나일 때만. 바뀌었으면 true */
  moveCampaign(id: string, from: readonly CampaignStatus[], patch: Partial<Campaign> & { status: CampaignStatus }): Promise<boolean>;
  deleteCampaign(id: string): Promise<void>;
  /** 수량 잡기 — 잡은 수 + q ≤ 준비 수량일 때만(한 번에 한 줄 — DB 함수). 잡았으면 true */
  claimReward(rewardId: string, quantity: number): Promise<boolean>;
  releaseReward(rewardId: string, quantity: number): Promise<void>;
  insertPledge(pledge: Pledge): Promise<void>;
  getPledge(id: string): Promise<Pledge | null>;
  findPledgeByOrderId(orderId: string): Promise<Pledge | null>;
  listPledgesByCampaign(campaignId: string): Promise<Pledge[]>;
  listPledgesByOwner(ownerHash: string): Promise<Pledge[]>;
  movePledge(id: string, from: readonly PledgeStatus[], patch: Partial<Pledge> & { status: PledgeStatus }): Promise<boolean>;
  putBillkey(sealed: SealedBillkey): Promise<void>;
  readBillkey(pledgeId: string): Promise<SealedBillkey | null>;
  removeBillkey(pledgeId: string): Promise<void>;
  putPayoutAccount(sealed: SealedPayoutAccount): Promise<void>;
  readPayoutAccount(campaignId: string): Promise<SealedPayoutAccount | null>;
  removePayoutAccount(campaignId: string): Promise<void>;
  getPayout(campaignId: string, stage: PayoutStage): Promise<Payout | null>;
  listPayouts(campaignId: string): Promise<Payout[]>;
  /** 모집 하나에 단계마다 지급 한 줄 — 이미 있으면 false */
  insertPayout(payout: Payout): Promise<boolean>;
  updatePayout(id: string, from: readonly Payout["status"][], patch: Partial<Payout> & { status: Payout["status"] }): Promise<boolean>;
  /** 이체 전 지급 줄의 금액을 새로 맞춘다(그 사이 환불) — 지금 상태가 ready 일 때만 */
  repricePayout(id: string, money: Pick<Payout, "gross" | "fee" | "net" | "amount">): Promise<boolean>;
  log(event: FundingEvent): Promise<void>;
  /** 회원 탈퇴 — 남겨야 하는 줄(결제 기록)의 계정 해시를 끊는다 */
  anonymizeOwner(ownerHash: string): Promise<number>;
}

const clone = <T,>(value: T): T => structuredClone(value);

/* ── 메모리(시험 · 합성 미리보기) ── */
export class MemoryFundingStore implements FundingStore {
  campaigns = new Map<string, Campaign>();
  pledges = new Map<string, Pledge>();
  billkeys = new Map<string, SealedBillkey>();
  accounts = new Map<string, SealedPayoutAccount>();
  /** 열쇠 = 모집 번호:단계 */
  payouts = new Map<string, Payout>();
  events: Array<FundingEvent & { at: string }> = [];
  async available() { return true; }
  async insertCampaign(campaign: Campaign) { if (this.campaigns.has(campaign.id)) throw new Error("FUNDING_DUPLICATE"); this.campaigns.set(campaign.id, clone(campaign)); }
  async getCampaign(id: string) { const row = this.campaigns.get(id); return row ? clone(row) : null; }
  async listCampaignsByOwner(ownerHash: string) { return [...this.campaigns.values()].filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(clone); }
  async listCampaignsByStatus(statuses: readonly CampaignStatus[]) { return [...this.campaigns.values()].filter((row) => statuses.includes(row.status)).map(clone); }
  async saveDraft(campaign: Campaign) {
    const row = this.campaigns.get(campaign.id);
    if (!row || row.status !== "draft") return false;
    this.campaigns.set(campaign.id, clone({ ...campaign, status: "draft" }));
    return true;
  }
  async moveCampaign(id: string, from: readonly CampaignStatus[], patch: Partial<Campaign> & { status: CampaignStatus }) {
    const row = this.campaigns.get(id);
    if (!row || !from.includes(row.status)) return false;
    const { rewards: _ignored, ...rest } = patch;
    this.campaigns.set(id, { ...row, ...clone(rest) });
    return true;
  }
  async deleteCampaign(id: string) { this.campaigns.delete(id); }
  async claimReward(rewardId: string, quantity: number) {
    for (const campaign of this.campaigns.values()) {
      const reward = campaign.rewards.find((item) => item.id === rewardId);
      if (!reward) continue;
      if (reward.claimed + quantity > reward.quantity) return false;
      reward.claimed += quantity;
      return true;
    }
    return false;
  }
  async releaseReward(rewardId: string, quantity: number) {
    for (const campaign of this.campaigns.values()) {
      const reward = campaign.rewards.find((item) => item.id === rewardId);
      if (reward) reward.claimed = Math.max(0, reward.claimed - quantity);
    }
  }
  async insertPledge(pledge: Pledge) {
    if ([...this.pledges.values()].some((row) => row.orderId === pledge.orderId || row.chargeOrderId === pledge.chargeOrderId)) throw new Error("FUNDING_DUPLICATE");
    this.pledges.set(pledge.id, clone(pledge));
  }
  async getPledge(id: string) { const row = this.pledges.get(id); return row ? clone(row) : null; }
  async findPledgeByOrderId(orderId: string) { const row = [...this.pledges.values()].find((item) => item.orderId === orderId); return row ? clone(row) : null; }
  async listPledgesByCampaign(campaignId: string) { return [...this.pledges.values()].filter((row) => row.campaignId === campaignId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(clone); }
  async listPledgesByOwner(ownerHash: string) { return [...this.pledges.values()].filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(clone); }
  async movePledge(id: string, from: readonly PledgeStatus[], patch: Partial<Pledge> & { status: PledgeStatus }) {
    const row = this.pledges.get(id);
    if (!row || !from.includes(row.status)) return false;
    this.pledges.set(id, { ...row, ...clone(patch) });
    return true;
  }
  async putBillkey(sealed: SealedBillkey) { this.billkeys.set(sealed.pledgeId, clone(sealed)); }
  async readBillkey(pledgeId: string) { const row = this.billkeys.get(pledgeId); return row ? clone(row) : null; }
  async removeBillkey(pledgeId: string) { this.billkeys.delete(pledgeId); }
  async putPayoutAccount(sealed: SealedPayoutAccount) { this.accounts.set(sealed.campaignId, clone(sealed)); }
  async readPayoutAccount(campaignId: string) { const row = this.accounts.get(campaignId); return row ? clone(row) : null; }
  async removePayoutAccount(campaignId: string) { this.accounts.delete(campaignId); }
  async getPayout(campaignId: string, stage: PayoutStage) { const row = this.payouts.get(`${campaignId}:${stage}`); return row ? clone(row) : null; }
  async listPayouts(campaignId: string) { return [...this.payouts.values()].filter((row) => row.campaignId === campaignId).sort((a, b) => a.stage - b.stage).map(clone); }
  async insertPayout(payout: Payout) { const key = `${payout.campaignId}:${payout.stage}`; if (this.payouts.has(key)) return false; this.payouts.set(key, clone(payout)); return true; }
  async updatePayout(id: string, from: readonly Payout["status"][], patch: Partial<Payout> & { status: Payout["status"] }) {
    const row = [...this.payouts.values()].find((item) => item.id === id);
    if (!row || !from.includes(row.status)) return false;
    const { id: _id, campaignId: _c, stage: _s, gross: _g, fee: _f, net: _n, amount: _a, ...rest } = patch;
    this.payouts.set(`${row.campaignId}:${row.stage}`, { ...row, ...clone(rest) });
    return true;
  }
  async repricePayout(id: string, money: Pick<Payout, "gross" | "fee" | "net" | "amount">) {
    const row = [...this.payouts.values()].find((item) => item.id === id);
    if (!row || row.status !== "ready") return false;
    this.payouts.set(`${row.campaignId}:${row.stage}`, { ...row, gross: money.gross, fee: money.fee, net: money.net, amount: money.amount });
    return true;
  }
  async log(event: FundingEvent) { this.events.push({ ...event, at: new Date().toISOString() }); }
  async anonymizeOwner(ownerHash: string) {
    let count = 0;
    for (const row of this.pledges.values()) if (row.ownerHash === ownerHash) { row.ownerHash = "deleted"; count++; }
    for (const row of this.campaigns.values()) if (row.ownerHash === ownerHash) { row.ownerHash = "deleted"; count++; }
    for (const row of this.billkeys.values()) if (row.ownerHash === ownerHash) this.billkeys.delete(row.pledgeId);
    return count;
  }
}

/* ── Supabase(운영) ── */
type Row = Record<string, unknown>;
const str = (value: unknown) => (value === null || value === undefined ? "" : String(value));
const num = (value: unknown) => Number(value ?? 0);
const fail = (table: string, error: { code?: string } | null) => { if (error) throw Object.assign(new Error(`FUNDING_STORE_FAILED:${table}`), { code: error.code }); };
const missing = (error: { code?: string } | null) => Boolean(error && MISSING_TABLE.has(error.code ?? ""));

const CAMPAIGN_COLUMNS = "id, owner_hash, status, title, summary, goal_amount, deadline, deadline_at, seller, withdrawal_note, fee_bps, charge_mode, seller_model, first_payout_bps, supply_terms_version, supply_agreed_at, has_payout_account, shipped_at, settled_at, submall_id, review_note, created_at, updated_at, published_at, closed_at";
const REWARD_COLUMNS = "id, campaign_id, name, price, quantity, claimed, ship_month, delay_promise, sort";
const PLEDGE_COLUMNS = "id, campaign_id, reward_id, owner_hash, quantity, amount, status, order_id, charge_order_id, tid, card_label, failure_code, failure_message, terms_version, ship_agreed, agreed_at, created_at, updated_at";
const PAYOUT_COLUMNS = "id, campaign_id, stage, gross, fee, net, amount, status, transferred_on, transferred_amount, provider_ref, result_code, created_at, updated_at";

const toReward = (row: Row): Reward => ({
  id: str(row.id), campaignId: str(row.campaign_id), name: str(row.name), price: num(row.price), quantity: num(row.quantity), claimed: num(row.claimed),
  shipMonth: str(row.ship_month), delayPromise: str(row.delay_promise), sort: num(row.sort),
});
const toCampaign = (row: Row, rewards: Reward[]): Campaign => ({
  id: str(row.id), ownerHash: str(row.owner_hash), status: str(row.status) as CampaignStatus, title: str(row.title), summary: str(row.summary),
  goalAmount: num(row.goal_amount), deadline: str(row.deadline).slice(0, 10), deadlineAt: str(row.deadline_at), seller: (row.seller ?? {}) as Seller,
  withdrawalNote: str(row.withdrawal_note), feeBps: row.fee_bps === null || row.fee_bps === undefined ? null : num(row.fee_bps),
  chargeMode: row.charge_mode === "reserve" || row.charge_mode === "immediate" ? row.charge_mode : null,
  sellerModel: row.seller_model === "direct" || row.seller_model === "broker" ? row.seller_model : null,
  firstPayoutBps: row.first_payout_bps === null || row.first_payout_bps === undefined ? null : num(row.first_payout_bps),
  supplyTermsVersion: str(row.supply_terms_version), supplyAgreedAt: row.supply_agreed_at ? str(row.supply_agreed_at) : null, hasPayoutAccount: row.has_payout_account === true,
  shippedAt: row.shipped_at ? str(row.shipped_at) : null, settledAt: row.settled_at ? str(row.settled_at) : null,
  submallId: row.submall_id ? str(row.submall_id) : null,
  reviewNote: str(row.review_note), createdAt: str(row.created_at), updatedAt: str(row.updated_at),
  publishedAt: row.published_at ? str(row.published_at) : null, closedAt: row.closed_at ? str(row.closed_at) : null,
  rewards: rewards.filter((reward) => reward.campaignId === str(row.id)).sort((a, b) => a.sort - b.sort),
});
const toPledge = (row: Row): Pledge => ({
  id: str(row.id), campaignId: str(row.campaign_id), rewardId: str(row.reward_id), ownerHash: str(row.owner_hash), quantity: num(row.quantity), amount: num(row.amount),
  status: str(row.status) as PledgeStatus, orderId: str(row.order_id), chargeOrderId: str(row.charge_order_id), tid: row.tid ? str(row.tid) : null,
  cardLabel: str(row.card_label), failureCode: str(row.failure_code), failureMessage: str(row.failure_message), termsVersion: str(row.terms_version), shipAgreed: str(row.ship_agreed),
  agreedAt: str(row.agreed_at), createdAt: str(row.created_at), updatedAt: str(row.updated_at),
});
const toPayout = (row: Row): Payout => ({
  id: str(row.id), campaignId: str(row.campaign_id), stage: num(row.stage) === 2 ? 2 : 1, gross: num(row.gross), fee: num(row.fee), net: num(row.net), amount: num(row.amount),
  status: str(row.status) as Payout["status"], transferredOn: str(row.transferred_on).slice(0, 10), transferredAmount: row.transferred_amount === null || row.transferred_amount === undefined ? null : num(row.transferred_amount),
  providerRef: str(row.provider_ref), resultCode: str(row.result_code), createdAt: str(row.created_at), updatedAt: str(row.updated_at),
});

const campaignRow = (c: Partial<Campaign>): Row => {
  const out: Row = {};
  const map: Array<[keyof Campaign, string]> = [["id", "id"], ["ownerHash", "owner_hash"], ["status", "status"], ["title", "title"], ["summary", "summary"], ["goalAmount", "goal_amount"],
    ["deadline", "deadline"], ["deadlineAt", "deadline_at"], ["seller", "seller"], ["withdrawalNote", "withdrawal_note"], ["feeBps", "fee_bps"], ["chargeMode", "charge_mode"],
    ["sellerModel", "seller_model"], ["firstPayoutBps", "first_payout_bps"], ["supplyTermsVersion", "supply_terms_version"], ["supplyAgreedAt", "supply_agreed_at"],
    ["hasPayoutAccount", "has_payout_account"], ["shippedAt", "shipped_at"], ["settledAt", "settled_at"],
    ["submallId", "submall_id"], ["reviewNote", "review_note"], ["createdAt", "created_at"], ["updatedAt", "updated_at"], ["publishedAt", "published_at"], ["closedAt", "closed_at"]];
  for (const [key, column] of map) if (c[key] !== undefined) out[column] = c[key];
  return out;
};
const rewardRow = (r: Reward): Row => ({ id: r.id, campaign_id: r.campaignId, name: r.name, price: r.price, quantity: r.quantity, claimed: r.claimed, ship_month: r.shipMonth, delay_promise: r.delayPromise, sort: r.sort });
const pledgeRow = (p: Partial<Pledge>): Row => {
  const out: Row = {};
  const map: Array<[keyof Pledge, string]> = [["id", "id"], ["campaignId", "campaign_id"], ["rewardId", "reward_id"], ["ownerHash", "owner_hash"], ["quantity", "quantity"], ["amount", "amount"],
    ["status", "status"], ["orderId", "order_id"], ["chargeOrderId", "charge_order_id"], ["tid", "tid"], ["cardLabel", "card_label"], ["failureCode", "failure_code"],
    ["failureMessage", "failure_message"], ["termsVersion", "terms_version"], ["shipAgreed", "ship_agreed"], ["agreedAt", "agreed_at"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]];
  for (const [key, column] of map) if (p[key] !== undefined) out[column] = p[key];
  return out;
};
const payoutRow = (p: Partial<Payout>): Row => {
  const out: Row = {};
  const map: Array<[keyof Payout, string]> = [["id", "id"], ["campaignId", "campaign_id"], ["stage", "stage"], ["gross", "gross"], ["fee", "fee"], ["net", "net"], ["amount", "amount"], ["status", "status"],
    ["transferredOn", "transferred_on"], ["transferredAmount", "transferred_amount"], ["providerRef", "provider_ref"], ["resultCode", "result_code"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]];
  for (const [key, column] of map) if (p[key] !== undefined) out[column] = p[key];
  if (out.transferred_on === "") out.transferred_on = null; // 날짜 칸 — 이체 전에는 빈 값이 아니라 null
  return out;
};

type Db = Pick<SupabaseClient, "from" | "rpc">;

export class SupabaseFundingStore implements FundingStore {
  constructor(private readonly db: Db) {}
  async available() {
    const { error } = await this.db.from(T.campaigns).select("id").limit(0);
    if (missing(error)) return false;
    fail(T.campaigns, error);
    return true;
  }
  private async withRewards(rows: Row[]): Promise<Campaign[]> {
    if (!rows.length) return [];
    const { data, error } = await this.db.from(T.rewards).select(REWARD_COLUMNS).in("campaign_id", rows.map((row) => str(row.id)));
    fail(T.rewards, error);
    const rewards = (data ?? []).map((row) => toReward(row as Row));
    return rows.map((row) => toCampaign(row, rewards));
  }
  async insertCampaign(campaign: Campaign) {
    const inserted = await this.db.from(T.campaigns).insert(campaignRow(campaign));
    fail(T.campaigns, inserted.error);
    if (campaign.rewards.length) {
      const rewards = await this.db.from(T.rewards).insert(campaign.rewards.map(rewardRow));
      if (rewards.error) { await this.db.from(T.campaigns).delete().eq("id", campaign.id); fail(T.rewards, rewards.error); }
    }
  }
  async getCampaign(id: string) {
    const { data, error } = await this.db.from(T.campaigns).select(CAMPAIGN_COLUMNS).eq("id", id).maybeSingle();
    if (missing(error)) return null;
    fail(T.campaigns, error);
    return data ? (await this.withRewards([data as Row]))[0] : null;
  }
  async listCampaignsByOwner(ownerHash: string) {
    const { data, error } = await this.db.from(T.campaigns).select(CAMPAIGN_COLUMNS).eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(50);
    if (missing(error)) return [];
    fail(T.campaigns, error);
    return this.withRewards((data ?? []) as Row[]);
  }
  async listCampaignsByStatus(statuses: readonly CampaignStatus[]) {
    const { data, error } = await this.db.from(T.campaigns).select(CAMPAIGN_COLUMNS).in("status", [...statuses]).order("deadline_at", { ascending: true }).limit(200);
    if (missing(error)) return [];
    fail(T.campaigns, error);
    return this.withRewards((data ?? []) as Row[]);
  }
  async saveDraft(campaign: Campaign) {
    const { id: _id, ownerHash: _owner, status: _status, createdAt: _created, rewards: _rewards, ...rest } = campaign;
    const { data, error } = await this.db.from(T.campaigns).update(campaignRow(rest)).eq("id", campaign.id).eq("status", "draft").select("id");
    fail(T.campaigns, error);
    if (!data?.length) return false;
    // 초안에는 참여가 없다 — 보상을 통째로 바꾼다
    const removed = await this.db.from(T.rewards).delete().eq("campaign_id", campaign.id);
    fail(T.rewards, removed.error);
    if (campaign.rewards.length) { const inserted = await this.db.from(T.rewards).insert(campaign.rewards.map(rewardRow)); fail(T.rewards, inserted.error); }
    return true;
  }
  async moveCampaign(id: string, from: readonly CampaignStatus[], patch: Partial<Campaign> & { status: CampaignStatus }) {
    const { rewards: _rewards, ...rest } = patch;
    const { data, error } = await this.db.from(T.campaigns).update(campaignRow(rest)).eq("id", id).in("status", [...from]).select("id");
    fail(T.campaigns, error);
    return Boolean(data?.length);
  }
  async deleteCampaign(id: string) { const { error } = await this.db.from(T.campaigns).delete().eq("id", id); if (!missing(error)) fail(T.campaigns, error); }
  async claimReward(rewardId: string, quantity: number) {
    const { data, error } = await this.db.rpc("funding_claim_reward", { p_reward_id: rewardId, p_quantity: quantity });
    fail("funding_claim_reward", error);
    return data === true;
  }
  async releaseReward(rewardId: string, quantity: number) {
    const { error } = await this.db.rpc("funding_release_reward", { p_reward_id: rewardId, p_quantity: quantity });
    fail("funding_release_reward", error);
  }
  async insertPledge(pledge: Pledge) { const { error } = await this.db.from(T.pledges).insert(pledgeRow(pledge)); fail(T.pledges, error); }
  async getPledge(id: string) {
    const { data, error } = await this.db.from(T.pledges).select(PLEDGE_COLUMNS).eq("id", id).maybeSingle();
    if (missing(error)) return null;
    fail(T.pledges, error);
    return data ? toPledge(data as Row) : null;
  }
  async findPledgeByOrderId(orderId: string) {
    const { data, error } = await this.db.from(T.pledges).select(PLEDGE_COLUMNS).eq("order_id", orderId).maybeSingle();
    if (missing(error)) return null;
    fail(T.pledges, error);
    return data ? toPledge(data as Row) : null;
  }
  async listPledgesByCampaign(campaignId: string) {
    const { data, error } = await this.db.from(T.pledges).select(PLEDGE_COLUMNS).eq("campaign_id", campaignId).order("created_at", { ascending: true }).limit(5000);
    if (missing(error)) return [];
    fail(T.pledges, error);
    return (data ?? []).map((row) => toPledge(row as Row));
  }
  async listPledgesByOwner(ownerHash: string) {
    const { data, error } = await this.db.from(T.pledges).select(PLEDGE_COLUMNS).eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(200);
    if (missing(error)) return [];
    fail(T.pledges, error);
    return (data ?? []).map((row) => toPledge(row as Row));
  }
  async movePledge(id: string, from: readonly PledgeStatus[], patch: Partial<Pledge> & { status: PledgeStatus }) {
    const { data, error } = await this.db.from(T.pledges).update(pledgeRow(patch)).eq("id", id).in("status", [...from]).select("id");
    fail(T.pledges, error);
    return Boolean(data?.length);
  }
  async putBillkey(sealed: SealedBillkey) {
    const e = sealed.envelope;
    const { error } = await this.db.from(T.billkeys).upsert({ pledge_id: sealed.pledgeId, owner_hash: sealed.ownerHash, key_version: e.keyVersion, wrapped_key: e.wrappedKey, wrap_nonce: e.wrapNonce, ciphertext: e.ciphertext, nonce: e.nonce });
    fail(T.billkeys, error);
  }
  async readBillkey(pledgeId: string) {
    const { data, error } = await this.db.from(T.billkeys).select("pledge_id, owner_hash, key_version, wrapped_key, wrap_nonce, ciphertext, nonce").eq("pledge_id", pledgeId).maybeSingle();
    if (missing(error)) return null;
    fail(T.billkeys, error);
    if (!data) return null;
    const row = data as Row;
    const envelope: Envelope = { keyVersion: str(row.key_version), wrappedKey: str(row.wrapped_key), wrapNonce: str(row.wrap_nonce), ciphertext: str(row.ciphertext), nonce: str(row.nonce) };
    return { pledgeId: str(row.pledge_id), ownerHash: str(row.owner_hash), envelope };
  }
  async removeBillkey(pledgeId: string) { const { error } = await this.db.from(T.billkeys).delete().eq("pledge_id", pledgeId); if (!missing(error)) fail(T.billkeys, error); }
  async putPayoutAccount(sealed: SealedPayoutAccount) {
    const e = sealed.envelope;
    const { error } = await this.db.from(T.accounts).upsert({ campaign_id: sealed.campaignId, owner_hash: sealed.ownerHash, key_version: e.keyVersion, wrapped_key: e.wrappedKey, wrap_nonce: e.wrapNonce, ciphertext: e.ciphertext, nonce: e.nonce });
    fail(T.accounts, error);
  }
  async readPayoutAccount(campaignId: string) {
    const { data, error } = await this.db.from(T.accounts).select("campaign_id, owner_hash, key_version, wrapped_key, wrap_nonce, ciphertext, nonce").eq("campaign_id", campaignId).maybeSingle();
    if (missing(error)) return null;
    fail(T.accounts, error);
    if (!data) return null;
    const row = data as Row;
    const envelope: Envelope = { keyVersion: str(row.key_version), wrappedKey: str(row.wrapped_key), wrapNonce: str(row.wrap_nonce), ciphertext: str(row.ciphertext), nonce: str(row.nonce) };
    return { campaignId: str(row.campaign_id), ownerHash: str(row.owner_hash), envelope };
  }
  async removePayoutAccount(campaignId: string) { const { error } = await this.db.from(T.accounts).delete().eq("campaign_id", campaignId); if (!missing(error)) fail(T.accounts, error); }
  async getPayout(campaignId: string, stage: PayoutStage) {
    const { data, error } = await this.db.from(T.payouts).select(PAYOUT_COLUMNS).eq("campaign_id", campaignId).eq("stage", stage).maybeSingle();
    if (missing(error)) return null;
    fail(T.payouts, error);
    return data ? toPayout(data as Row) : null;
  }
  async listPayouts(campaignId: string) {
    const { data, error } = await this.db.from(T.payouts).select(PAYOUT_COLUMNS).eq("campaign_id", campaignId).order("stage", { ascending: true });
    if (missing(error)) return [];
    fail(T.payouts, error);
    return (data ?? []).map((row) => toPayout(row as Row));
  }
  async insertPayout(payout: Payout) {
    const { error } = await this.db.from(T.payouts).insert(payoutRow(payout));
    if (error?.code === "23505") return false; // 모집 하나에 단계마다 한 줄(unique campaign_id, stage)
    fail(T.payouts, error);
    return true;
  }
  async updatePayout(id: string, from: readonly Payout["status"][], patch: Partial<Payout> & { status: Payout["status"] }) {
    // 금액 칸(gross · fee · net · amount · stage)은 만든 뒤 바꾸지 않는다
    const { id: _id, campaignId: _c, stage: _s, gross: _g, fee: _f, net: _n, amount: _a, ...rest } = patch;
    const { data, error } = await this.db.from(T.payouts).update(payoutRow(rest)).eq("id", id).in("status", [...from]).select("id");
    fail(T.payouts, error);
    return Boolean(data?.length);
  }
  async repricePayout(id: string, money: Pick<Payout, "gross" | "fee" | "net" | "amount">) {
    const { data, error } = await this.db.from(T.payouts).update({ gross: money.gross, fee: money.fee, net: money.net, amount: money.amount }).eq("id", id).eq("status", "ready").select("id");
    fail(T.payouts, error);
    return Boolean(data?.length);
  }
  async log(event: FundingEvent) {
    const { error } = await this.db.from(T.events).insert({ campaign_id: event.campaignId, pledge_id: event.pledgeId, actor: event.actor, action: event.action, result: event.result, code: (event.code ?? "").slice(0, 40) });
    fail(T.events, error);
  }
  async anonymizeOwner(ownerHash: string) {
    let count = 0;
    const billkeys = await this.db.from(T.billkeys).delete().eq("owner_hash", ownerHash);
    if (!missing(billkeys.error)) fail(T.billkeys, billkeys.error);
    for (const table of [T.pledges, T.campaigns]) {
      const { count: changed, error } = await this.db.from(table).update({ owner_hash: "deleted" }, { count: "exact" }).eq("owner_hash", ownerHash);
      if (missing(error)) continue;
      fail(table, error);
      count += changed ?? 0;
    }
    return count;
  }
}
