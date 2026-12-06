-- 기다렸다 깨어나 잇기(lib/rules/wait-wake.json 한 표 · lib/wait) — 기다림 한 건 = 무엇을 기다리나(kind) + 어떻게 확인하나(check_body) + 언제까지(deadline · max_checks) + 깨어나면 무엇을 잇나(resume).
-- 새 표 둘만 만든다(다른 표는 건드리지 않는다). 서비스 열쇠로만 접근. 반복 실행 안전.
-- 운영 적용은 사장님 OK 뒤(한 개씩), 문 TALK_WAIT_ENABLED 를 켜기 전에. 표가 없으면 앱은 이 서버의 메모리로 돈다(lib/wait/store-supabase.ts withWaitFallback).
-- 표에는 이름 · 주소 · 견줄 글 · 받은 답의 '누구에게서'만 — 화면 글 · 답 내용 · 메일 주소는 없다(메일 주소는 봉인 route 를 그때 열어 읽는다).

create table if not exists public.talk_waits (
  id             uuid primary key default gen_random_uuid(),
  owner_hash     text not null,
  plan_id        text,
  name           text not null,
  kind           text not null,
  check_body     jsonb not null,
  resume         jsonb not null,
  status         text not null default 'watching',
  deadline       timestamptz not null,
  next_check_at  timestamptz,
  checks         integer not null default 0,
  max_checks     integer not null default 0,
  blocked_reason text,
  got            jsonb not null default '[]'::jsonb,
  route          text,
  agent_run_id   text,
  version        integer not null default 1,
  claimed_until  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  ended_at       timestamptz
);
do $$ begin
  alter table public.talk_waits add constraint talk_waits_kind check (kind in ('condition', 'time', 'reply'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talk_waits add constraint talk_waits_status check (status in ('watching', 'blocked', 'woke', 'expired', 'capped', 'cancelled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talk_waits add constraint talk_waits_name check (char_length(name) between 1 and 60);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talk_waits add constraint talk_waits_counts check (checks >= 0 and max_checks >= 0 and version >= 1);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talk_waits add constraint talk_waits_blocked_reason check (blocked_reason is null or blocked_reason in ('site_blocked', 'login', 'http', 'unreadable', 'network', 'channel'));
exception when duplicate_object then null; end $$;

-- 손님당 열린 같은 이름은 하나(동시에 두 번 만들어도 하나만 들어간다)
create unique index if not exists talk_waits_open_name on public.talk_waits (owner_hash, name) where status in ('watching', 'blocked');
-- 5분 실행이 때가 된 열린 기다림을 찾는다
create index if not exists talk_waits_due on public.talk_waits (next_check_at) where status in ('watching', 'blocked');
create index if not exists talk_waits_owner on public.talk_waits (owner_hash, status);

alter table public.talk_waits enable row level security;
revoke all on public.talk_waits from public, anon, authenticated;
grant all on public.talk_waits to service_role;

-- 알림 한 줄 = 앱 안 목록 + 메일 보낼 곳. 같은 기다림 · 같은 갈래 · 같은 확인 수는 한 줄(두 번 넣어도 메일이 두 번 가지 않는다)
create table if not exists public.talk_wait_notices (
  id          uuid primary key default gen_random_uuid(),
  wait_id     uuid not null references public.talk_waits (id) on delete cascade,
  owner_hash  text not null,
  outcome     text not null,
  at_check    integer not null default 0,
  title       text not null,
  line        text not null,
  href        text not null,
  route       text,
  mail_state  text not null default 'none',
  mail_after  timestamptz,
  seen_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (wait_id, outcome, at_check)
);
do $$ begin
  alter table public.talk_wait_notices add constraint talk_wait_notices_outcome check (outcome in ('met', 'expired', 'cancelled', 'blocked', 'recovered', 'capped'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talk_wait_notices add constraint talk_wait_notices_mail_state check (mail_state in ('none', 'pending', 'sent', 'skipped'));
exception when duplicate_object then null; end $$;

create index if not exists talk_wait_notices_owner on public.talk_wait_notices (owner_hash, created_at desc);
create index if not exists talk_wait_notices_mail on public.talk_wait_notices (mail_after) where mail_state = 'pending';

alter table public.talk_wait_notices enable row level security;
revoke all on public.talk_wait_notices from public, anon, authenticated;
grant all on public.talk_wait_notices to service_role;
