-- 보상형 펀딩(선주문 · 후원 — 실제 돈) 표 일곱과 수량 함수 둘(2026-12-08 초안 · 2026-12-09 직접 판매로 고침 — 아직 어디에도 적용 안 함, 사장님 OK 뒤 적용). 서비스 열쇠로만 접근한다. 반복 실행 안전.
-- 적용해도 코드는 FUNDING_REAL_ENABLED=1 일 때만 쓴다(기본 꺼짐 — 사장님 '병합해' · 수수료율 · 약관 글 넣기 뒤). lib/funding/store.ts
-- 법의 선: 실제 돈은 보상형만(수익 배분 · 지분 · 이자 · 원금 같은 투자형은 표에 담지 않는다 — 투자형은 하지 않는다, 2026-12-09).
-- 기본 구조(direct): 오늘창업 = 판매자(지금 연결된 나이스페이 일반 카드 결제로 바로 결제 · 미달이면 전액 취소), 창업자 = 만드는 곳 · 공급자(공급 약정 동의),
--   지급 = 운영자가 은행에서 직접 이체하고 기록(1차 · 2차). 중개형(broker)은 지급대행 계약 뒤의 선택지로 칸만 남긴다.
--
-- funding_campaigns  모집 하나 — 만드는 곳 신원(seller: 상호 · 대표 · 사업자등록번호 · 주소 · 연락처)은 참여자에게 보이는 공개 정보. 공개 때 수수료율 · 결제 방식 · 판매 모델 · 1차 비율을 박아 둔다.
--                    공급 약정 동의(판 이름 · 시각), 정산 계좌가 있는지(값은 아래 봉투 표), '보냈어요' 시각, 마감 처리 끝 시각(settled_at — 미달이면 결제가 하나도 남지 않았을 때만).
-- funding_rewards    보상 — 값(원) · 준비 수량 · 잡힌 수량(claimed ≤ quantity, 함수로만 늘린다) · 보내는 달 · 못 지킬 때 약속.
-- funding_pledges    참여 — 상태 · 금액(원 단위 정수) · 고정 주문 번호(결제 · 마감 결제). 카드 번호 칸 없음(카드사 이름만). 참여 때 약정한 보내는 달(ship_agreed).
--                    cancel_pending = 취소를 불렀는데 아직 확인 못 함(확인 필요) — 마감 처리를 다시 돌리면 같은 취소 번호로 이어서 끝낸다.
-- funding_billkeys   나이스페이 빌링키를 봉인한 봉투(lib/agent/vault-sealed/crypto.ts 와 같은 AES-256-GCM, 열쇠는 워커의 CONNECT_VAULT_KEY). 평문 칸 없음.
--                    결제가 끝나거나 취소 · 탈퇴하면 나이스페이 빌링키 삭제를 시도하고 이 줄을 지운다.
-- funding_payout_accounts 창업자 정산 계좌를 봉인한 봉투(빌링키와 같은 봉인 · 평문 칸 없음). 운영자 화면에서만 연다. 2차 지급 기록 · 모집 취소 · 미달 · 탈퇴 때 지운다.
-- funding_payouts    지급 — 모집 하나에 단계(1 · 2)마다 한 줄(unique (campaign_id, stage)). gross = fee + net(check), 0 <= amount <= net.
--                    ready(이체 전) → sent(이체함 — 이체한 날 · 금액, 금액은 보낼 금액과 같아야 · check). 중개형은 waiting_contract → requested → done.
-- funding_events     돈 · 상태 사건 기록 — 시각 · 모집 · 참여 · 누가 · 무엇을 · 결과 · 코드. 카드 · 빌링키 · 개인정보는 남기지 않는다.
-- 보관: 회원 탈퇴 때 결제 전 참여 · 초안 모집 · 빌링키 봉투는 지우고, 결제 · 환불된 참여와 끝난 모집은 전자상거래법 대금결제 · 공급 기록이라
--       지금 결제 표(payment_orders)와 같이 계정 해시만 'deleted' 로 끊어 남긴다(lib/funding/service.ts forgetOwner · lib/account-delete.ts).

create table if not exists public.funding_campaigns (
  id uuid primary key,
  owner_hash text not null,
  status text not null default 'draft',
  title text not null default '',
  summary text not null default '',
  goal_amount integer not null default 0,
  deadline date,
  deadline_at timestamptz,
  seller jsonb not null default '{}'::jsonb,
  withdrawal_note text not null default '',
  fee_bps integer,
  charge_mode text,
  seller_model text,
  first_payout_bps integer,
  supply_terms_version text not null default '',
  supply_agreed_at timestamptz,
  has_payout_account boolean not null default false,
  shipped_at timestamptz,
  settled_at timestamptz,
  submall_id text,
  review_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  closed_at timestamptz
);
do $$ begin
  alter table public.funding_campaigns add constraint funding_campaigns_status check (status in ('draft','review','public','succeeded','failed','canceled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.funding_campaigns add constraint funding_campaigns_shape check (
    char_length(title) <= 80 and char_length(summary) <= 3200 and char_length(withdrawal_note) <= 600 and char_length(review_note) <= 300
    and goal_amount between 0 and 1000000000
    and (fee_bps is null or fee_bps between 0 and 10000)
    and (charge_mode is null or charge_mode in ('reserve','immediate'))
    and (seller_model is null or seller_model in ('direct','broker'))
    and (first_payout_bps is null or first_payout_bps between 1000 and 9000)
    and char_length(supply_terms_version) <= 40
    and octet_length(seller::text) <= 2048
    and (status in ('draft','review','canceled') or (fee_bps is not null and charge_mode is not null and seller_model is not null and first_payout_bps is not null and goal_amount >= 10000 and deadline_at is not null))
    and (status in ('draft','canceled') or supply_agreed_at is not null)
    and (shipped_at is null or status = 'succeeded')
  );
exception when duplicate_object then null; end $$;
create index if not exists funding_campaigns_owner_idx on public.funding_campaigns (owner_hash, created_at desc);
create index if not exists funding_campaigns_status_idx on public.funding_campaigns (status, deadline_at);

create table if not exists public.funding_rewards (
  id uuid primary key,
  campaign_id uuid not null references public.funding_campaigns (id) on delete cascade,
  name text not null default '',
  price integer not null default 0,
  quantity integer not null default 0,
  claimed integer not null default 0,
  ship_month text not null default '',
  delay_promise text not null default '',
  sort integer not null default 0
);
do $$ begin
  alter table public.funding_rewards add constraint funding_rewards_shape check (
    char_length(name) <= 60 and char_length(delay_promise) <= 300 and char_length(ship_month) <= 7
    and price between 0 and 10000000 and quantity between 0 and 100000 and claimed >= 0 and claimed <= quantity
  );
exception when duplicate_object then null; end $$;
create index if not exists funding_rewards_campaign_idx on public.funding_rewards (campaign_id);

create table if not exists public.funding_pledges (
  id uuid primary key,
  campaign_id uuid not null references public.funding_campaigns (id) on delete restrict,
  reward_id uuid not null references public.funding_rewards (id) on delete restrict,
  owner_hash text not null,
  quantity integer not null,
  amount integer not null,
  status text not null default 'card_pending',
  order_id text not null unique,
  charge_order_id text not null unique,
  tid text unique,
  card_label text not null default '',
  failure_code text not null default '',
  failure_message text not null default '',
  terms_version text not null,
  ship_agreed text not null default '',
  agreed_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
do $$ begin
  alter table public.funding_pledges add constraint funding_pledges_status check (status in ('card_pending','reserved','charging','paid','cancel_pending','charge_failed','canceled','refunded'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.funding_pledges add constraint funding_pledges_shape check (
    quantity between 1 and 100 and amount > 0
    and char_length(order_id) between 6 and 64 and char_length(charge_order_id) between 6 and 64
    and (tid is null or char_length(tid) <= 64) and char_length(card_label) <= 20
    and char_length(failure_code) <= 40 and char_length(failure_message) <= 200
    and char_length(ship_agreed) <= 7
    and (status not in ('paid','cancel_pending','refunded') or tid is not null)
  );
exception when duplicate_object then null; end $$;
create index if not exists funding_pledges_campaign_idx on public.funding_pledges (campaign_id, status);
create index if not exists funding_pledges_owner_idx on public.funding_pledges (owner_hash, created_at desc);

create table if not exists public.funding_billkeys (
  pledge_id uuid primary key references public.funding_pledges (id) on delete cascade,
  owner_hash text not null,
  key_version text not null,
  wrapped_key text not null,
  wrap_nonce text not null,
  ciphertext text not null,
  nonce text not null,
  created_at timestamptz not null default now()
);
do $$ begin
  alter table public.funding_billkeys add constraint funding_billkeys_shape check (char_length(key_version) <= 10 and char_length(ciphertext) <= 1024);
exception when duplicate_object then null; end $$;
create index if not exists funding_billkeys_owner_idx on public.funding_billkeys (owner_hash);

create table if not exists public.funding_payout_accounts (
  campaign_id uuid primary key references public.funding_campaigns (id) on delete cascade,
  owner_hash text not null,
  key_version text not null,
  wrapped_key text not null,
  wrap_nonce text not null,
  ciphertext text not null,
  nonce text not null,
  created_at timestamptz not null default now()
);
do $$ begin
  alter table public.funding_payout_accounts add constraint funding_payout_accounts_shape check (char_length(key_version) <= 10 and char_length(ciphertext) <= 1024);
exception when duplicate_object then null; end $$;
create index if not exists funding_payout_accounts_owner_idx on public.funding_payout_accounts (owner_hash);

create table if not exists public.funding_payouts (
  id uuid primary key,
  campaign_id uuid not null references public.funding_campaigns (id) on delete restrict,
  stage smallint not null default 1,
  gross integer not null,
  fee integer not null,
  net integer not null,
  amount integer not null,
  status text not null default 'ready',
  transferred_on date,
  transferred_amount integer,
  provider_ref text not null default '',
  result_code text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
do $$ begin
  alter table public.funding_payouts add constraint funding_payouts_status check (status in ('ready','sent','waiting_contract','requested','done','failed'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.funding_payouts add constraint funding_payouts_stage unique (campaign_id, stage);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.funding_payouts add constraint funding_payouts_money check (
    stage in (1, 2) and gross >= 0 and fee >= 0 and net >= 0 and gross = fee + net and amount >= 0 and amount <= net
    and char_length(provider_ref) <= 80 and char_length(result_code) <= 20
    and (status <> 'sent' or (transferred_on is not null and transferred_amount = amount))
  );
exception when duplicate_object then null; end $$;

create table if not exists public.funding_events (
  id bigint generated by default as identity primary key,
  campaign_id uuid,
  pledge_id uuid,
  actor text not null,
  action text not null,
  result text not null default 'ok',
  code text not null default '',
  at timestamptz not null default now()
);
do $$ begin
  alter table public.funding_events add constraint funding_events_shape check (
    actor in ('owner','backer','operator','system') and result in ('ok','error','blocked') and char_length(action) <= 40 and char_length(code) <= 40
  );
exception when duplicate_object then null; end $$;
create index if not exists funding_events_campaign_at on public.funding_events (campaign_id, at desc);

drop trigger if exists funding_campaigns_touch_updated_at on public.funding_campaigns;
create trigger funding_campaigns_touch_updated_at before update on public.funding_campaigns for each row execute function public.touch_updated_at();
drop trigger if exists funding_pledges_touch_updated_at on public.funding_pledges;
create trigger funding_pledges_touch_updated_at before update on public.funding_pledges for each row execute function public.touch_updated_at();
drop trigger if exists funding_payouts_touch_updated_at on public.funding_payouts;
create trigger funding_payouts_touch_updated_at before update on public.funding_payouts for each row execute function public.touch_updated_at();

-- 수량 잡기 · 풀기 — 한 줄 잠금으로 동시에 눌러도 준비 수량을 넘지 않는다(잡았으면 true)
create or replace function public.funding_claim_reward(p_reward_id uuid, p_quantity integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_rows integer;
begin
  if p_quantity is null or p_quantity < 1 then return false; end if;
  update public.funding_rewards set claimed = claimed + p_quantity
   where id = p_reward_id and claimed + p_quantity <= quantity;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.funding_release_reward(p_reward_id uuid, p_quantity integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_quantity is null or p_quantity < 1 then return; end if;
  update public.funding_rewards set claimed = greatest(0, claimed - p_quantity) where id = p_reward_id;
end;
$$;

alter table public.funding_campaigns enable row level security;
alter table public.funding_rewards enable row level security;
alter table public.funding_pledges enable row level security;
alter table public.funding_billkeys enable row level security;
alter table public.funding_payout_accounts enable row level security;
alter table public.funding_payouts enable row level security;
alter table public.funding_events enable row level security;
revoke all on public.funding_campaigns, public.funding_rewards, public.funding_pledges, public.funding_billkeys, public.funding_payout_accounts, public.funding_payouts, public.funding_events from public, anon, authenticated;
grant all on public.funding_campaigns, public.funding_rewards, public.funding_pledges, public.funding_billkeys, public.funding_payout_accounts, public.funding_payouts, public.funding_events to service_role;
revoke all on function public.funding_claim_reward(uuid, integer), public.funding_release_reward(uuid, integer) from public, anon, authenticated;
grant execute on function public.funding_claim_reward(uuid, integer), public.funding_release_reward(uuid, integer) to service_role;
