-- 자율 채팅 대화 크레딧(2026-12-05 초안 — 결제 PR, 사장님 OK 뒤 적용). 서비스 열쇠로만 접근한다. 반복 실행 안전.
-- 적용해도 계량 코드는 환경값 TALK_CREDITS_ENABLED=1 · 숫자 설정(TALK_CREDIT_KRW · TALK_CREDITS_FREE)이 있고 운영자 계정일 때만 쓴다(lib/credits/server.ts).
--
-- talk_credit_ledger   장부 한 줄 = 일 하나(참고 앱 구조: 한도 · 쿠폰 · 충전 잔액 — 명세 05 §2)
--   owner_id            계정(payment_orders.owner_id 와 같은 값)
--   seq                 계정 안 순서 번호 — (owner_id, seq) 하나뿐: 동시에 깎으면 늦은 쪽이 다시 읽고 다시 계산한다(음수 방지)
--   entry_key           계정 안 열쇠 — (owner_id, entry_key) 하나뿐: 같은 차례(말 번호)는 두 번 깎지 않는다
--   kind                turn(차례 하나를 깎음) · ticket_use(쿠폰 직접 쓰기) · ticket_grant(쿠폰 받기) · balance_grant(잔액 받기)
--   window_start        기간 창의 시작(한국 새벽 4시 기준 — lib/credits/period.ts)
--   allowance_credits   기본 한도(+ 쿠폰이 채운 몫)에서 쓴 크레딧 · balance_credits 잔액에서 쓴(turn) / 받은(balance_grant) 크레딧
--   absorbed_credits    남은 것이 없어 깎지 못한 몫(기록만 — 손님 크레딧은 0 아래로 내려가지 않는다)
--   ticket_count · ticket_kind · ticket_credits  쓴(받은) 쿠폰 장수 · 종류(reset · invite) · 그 쿠폰이 채운 크레딧
--   cost_krw            그 차례의 실제 AI 원가(원, 장부 확인용 — 손님 화면에는 보이지 않는다)
-- 산 것(요금제 이용권 · 충전 · 쿠폰)은 이 표가 아니라 payment_orders(opportunity.product = 'talk-credits')의 끝난 주문에서 읽는다 — 환불하면 저절로 빠진다.
-- talk_credit_settings 자동 사용 설정(참고 앱 credit_settings) — 자동 사용은 기본 꺼짐(돈 · 쿠폰이 저절로 나가는 설정을 기본으로 켜지 않는다).
-- 지우기: 회원 탈퇴 때 그 계정 줄을 모두(lib/account-delete.ts). 결제 주문은 법정 보존이라 그대로.
create table if not exists public.talk_credit_ledger (
  owner_id text not null,
  seq integer not null,
  entry_key text not null,
  kind text not null,
  window_start timestamptz,
  allowance_credits integer not null default 0,
  balance_credits integer not null default 0,
  absorbed_credits integer not null default 0,
  ticket_count integer not null default 0,
  ticket_kind text,
  ticket_credits integer not null default 0,
  cost_krw numeric(12, 2),
  created_at timestamptz not null default now()
);
do $$ begin
  alter table public.talk_credit_ledger add constraint talk_credit_ledger_seq primary key (owner_id, seq);
exception when duplicate_object or invalid_table_definition then null; end $$;
do $$ begin
  alter table public.talk_credit_ledger add constraint talk_credit_ledger_key unique (owner_id, entry_key);
exception when duplicate_object or duplicate_table then null; end $$;
do $$ begin
  alter table public.talk_credit_ledger add constraint talk_credit_ledger_values check (
    kind in ('turn', 'ticket_use', 'ticket_grant', 'balance_grant')
    and seq > 0
    and char_length(owner_id) between 1 and 200
    and char_length(entry_key) between 1 and 200
    and allowance_credits >= 0 and balance_credits >= 0 and absorbed_credits >= 0 and ticket_count >= 0 and ticket_credits >= 0
    and (ticket_kind is null or ticket_kind in ('reset', 'invite'))
  );
exception when duplicate_object then null; end $$;
create index if not exists talk_credit_ledger_window_idx on public.talk_credit_ledger (owner_id, window_start);

create table if not exists public.talk_credit_settings (
  owner_id text primary key,
  credit_auto_use boolean not null default false,
  ticket_auto_use boolean not null default false,
  auto_use_order text not null default 'ticket_first',
  ticket_order text not null default 'invite,reset',
  spending_until timestamptz,
  updated_at timestamptz not null default now()
);
do $$ begin
  alter table public.talk_credit_settings add constraint talk_credit_settings_values check (
    auto_use_order in ('ticket_first', 'credit_first') and char_length(ticket_order) <= 40 and char_length(owner_id) between 1 and 200
  );
exception when duplicate_object then null; end $$;

alter table public.talk_credit_ledger enable row level security;
alter table public.talk_credit_settings enable row level security;
revoke all on public.talk_credit_ledger from public, anon, authenticated;
revoke all on public.talk_credit_settings from public, anon, authenticated;
grant all on public.talk_credit_ledger to service_role;
grant all on public.talk_credit_settings to service_role;
