-- 실행형 에이전트가 쓰는 계정별 저장 표(2026-12-04, 사장님 OK). 모두 서비스 열쇠로만 접근한다. 반복 실행 안전.
-- account_prefs: '어디까지 알아서 할까요' 단계 · work_boards: 서류 준비 상황판 · work_notice_*: 작업 알림(옛 소식 버리기 · 한 번만 보내기 · 미뤄 둔 알림 · 손님 알림 설정).
-- 손님이 올린 사본을 담는 work_files 는 보관 기간과 개인정보 처리방침을 정한 뒤에 따로 만든다.
create table if not exists public.account_prefs (
  owner_hash text primary key,
  autonomy text not null default 'ask_irreversible',
  updated_at timestamptz not null default now()
);
do $$ begin
  alter table public.account_prefs add constraint account_prefs_autonomy check (autonomy in ('ask_all','ask_irreversible','max_auto'));
exception when duplicate_object then null; end $$;

create table if not exists public.work_boards (
  id text primary key,
  owner_hash text not null,
  plan_id text,
  revision integer not null default 1,
  board jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists work_boards_owner_idx on public.work_boards (owner_hash, updated_at desc);

create table if not exists public.work_notice_slots (
  slot text primary key,
  owner text not null,
  stamp bigint not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.work_notice_sends (
  slot text not null,
  stamp bigint not null,
  channel text not null,
  owner text not null,
  notice_key text not null,
  result text not null default 'claimed',
  at timestamptz not null default now(),
  primary key (slot, stamp, channel)
);
do $$ begin
  alter table public.work_notice_sends add constraint work_notice_sends_channel check (channel in ('mail','alimtalk','sms','web_push','ios_push'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.work_notice_sends add constraint work_notice_sends_result check (result in ('claimed','sent','failed'));
exception when duplicate_object then null; end $$;

create table if not exists public.work_notice_deferred (
  slot text not null,
  channel text not null,
  stamp bigint not null,
  until timestamptz not null,
  owner text not null,
  run_id text not null,
  notice jsonb not null,
  attempt integer not null default 0,
  primary key (slot, channel)
);
create index if not exists work_notice_deferred_until on public.work_notice_deferred (until);

create table if not exists public.work_notice_prefs (
  owner text primary key,
  enabled boolean not null default true,
  progress boolean not null default true,
  done boolean not null default true,
  hidden boolean not null default false,
  off_channels text[] not null default '{}'
);

alter table public.account_prefs enable row level security;
alter table public.work_boards enable row level security;
alter table public.work_notice_slots enable row level security;
alter table public.work_notice_sends enable row level security;
alter table public.work_notice_deferred enable row level security;
alter table public.work_notice_prefs enable row level security;
revoke all on public.account_prefs, public.work_boards, public.work_notice_slots, public.work_notice_sends, public.work_notice_deferred, public.work_notice_prefs from public, anon, authenticated;
grant all on public.account_prefs, public.work_boards, public.work_notice_slots, public.work_notice_sends, public.work_notice_deferred, public.work_notice_prefs to service_role;
