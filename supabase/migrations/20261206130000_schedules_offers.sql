-- 예약 작업 · 앱 안 알림 · 먼저 하는 제안(자율 채팅) — 운영자만 + 스위치(TALK_SCHEDULE_ENABLED · TALK_SUGGEST_ENABLED, 기본 꺼짐).
-- people · playbooks · schedules · playbook_runs 는 저장소 밖 설계 13 의 6장 SQL 을 글자 그대로 옮긴다(연결 · 직원 연결이 같은 표를 쓴다 —
-- playbooks.person_id 가 people 을 가리켜 people 도 함께 만든다. 다른 파일이 먼저 만들었으면 if not exists 라 그대로 지나간다).
-- 대화에서 만든 예약 = playbooks(sources 의 kind 'chat') 한 줄 + schedules 한 줄. AI 는 초안(draft)만 쓰고, 사장님이 눌러야 active 가 된다.
-- 5분 예약 실행은 next_run_at 이 지난 active 줄을 'next_run_at 이 그 값일 때만' 바꾸는 조건 쓰기로 한 번만 집는다(claimed_until 은 실행 중 표시).
-- talk_activity: 앱 안 알림 목록(참고 앱 activity 의 unread · seen) + 메일 보낼 줄(밤에는 아침까지 미룬다). 같은 실행 · 같은 종류는 한 줄.
-- talk_offers: 먼저 하는 제안(참고 앱 offers — 받기 · 좋아요 · 거절 · 거절 되돌리기 · 봄 · 노출). 하루(한국 날짜) 상한은 코드가 센다.
-- talk_notice_settings: 알림 설정의 '에이전트가 스스로 한 일'(참고 앱 notification-settings 의 system_owned_actions) 한 칸.
-- 탈퇴: lib/schedule/delete.ts — talk_activity → talk_offers → talk_notice_settings → playbook_runs → schedules → playbooks → people(표가 없으면 건너뜀).

-- ④ 사람(사람 탭) — 직원 · 거래처. 동의 기록이 없으면 시연 · 업무 계정 읽기가 잠긴다.
create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  group_key text not null default 'staff',   -- staff | partner | other
  name text not null,
  role text not null default '',
  consent jsonb,                             -- {at, method: paper|electronic, scope: [demo, accounts, documents]}
  status text not null default 'active',     -- active | left
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
do $$ begin
  alter table public.people add constraint people_shape check (
    group_key in ('staff','partner','other') and status in ('active','left')
    and char_length(name) between 1 and 40 and char_length(role) <= 40
    and (consent is null or octet_length(consent::text) <= 2048)
  );
exception when duplicate_object then null; end $$;
create index if not exists people_owner_idx on public.people (owner_hash, group_key);

-- ⑤ 업무 절차 — 초안 → 확정 → 멈춤. body = {trigger, steps[], connections[], checks[], stops[]}(저장 전 비밀 모양 검사)
create table if not exists public.playbooks (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  person_id uuid references public.people (id) on delete set null,
  name text not null,
  status text not null default 'draft',      -- draft | active | paused | archived
  version integer not null default 1,
  body jsonb not null,
  autonomy text not null default 'ask_irreversible',
  sources jsonb not null default '[]'::jsonb, -- [{kind: demo|document|apps|chat, ref, at}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz
);
do $$ begin
  alter table public.playbooks add constraint playbooks_shape check (
    status in ('draft','active','paused','archived')
    and autonomy in ('ask_all','ask_irreversible','max_auto')
    and char_length(name) between 1 and 80
    and octet_length(body::text) <= 65536 and octet_length(sources::text) <= 8192
  );
exception when duplicate_object then null; end $$;
create index if not exists playbooks_owner_idx on public.playbooks (owner_hash, status);

-- ⑦ 예약 — AI 초안(draft) → 사장님 확정(active). 5분 예약 실행이 next_run_at 이 지난 active 줄을 claimed_until 로 한 번만 집는다.
create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  playbook_id uuid not null references public.playbooks (id) on delete cascade,
  status text not null default 'draft',      -- draft | active | paused
  rule jsonb not null,                       -- {freq: daily|weekly|monthly|once, days:[1..7], monthday, at:'09:00', tz:'Asia/Seoul', until?}
  next_run_at timestamptz,
  last_run_at timestamptz,
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
do $$ begin
  alter table public.schedules add constraint schedules_shape check (status in ('draft','active','paused') and octet_length(rule::text) <= 1024);
exception when duplicate_object then null; end $$;
create index if not exists schedules_due_idx on public.schedules (next_run_at) where status = 'active';

-- ⑧ 실행 기록 — 걸음마다 결과 한 줄(값 · 화면 글 없음). 1년 보관.
create table if not exists public.playbook_runs (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  playbook_id uuid references public.playbooks (id) on delete set null,
  playbook_version integer not null,
  schedule_id uuid references public.schedules (id) on delete set null,
  trigger text not null,                     -- schedule | request | retry
  status text not null default 'queued',
  step integer not null default 0,
  log jsonb not null default '[]'::jsonb,    -- [{step, at, result: ok|fail|asked|handed, line}]
  agent_run_id text,
  waiting_until timestamptz,
  cost_won integer not null default 0,
  error_code text,
  acknowledged_at timestamptz,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
do $$ begin
  alter table public.playbook_runs add constraint playbook_runs_shape check (
    trigger in ('schedule','request','retry')
    and status in ('queued','running','waiting_approval','waiting_human','done','failed','expired','stopped','skipped')
    and octet_length(log::text) <= 32768
  );
exception when duplicate_object then null; end $$;
create index if not exists playbook_runs_owner_idx on public.playbook_runs (owner_hash, started_at desc);
create index if not exists playbook_runs_waiting_idx on public.playbook_runs (status, waiting_until);

-- 앱 안 알림 목록 · 메일 보낼 줄 — 글은 서버가 완성한다(lib/schedule/notices.ts 의 표). route = 메일 받을 계정을 다시 찾는 봉인(lib/notify-work/handle.ts — 가명과 짝일 때만 열린다)
create table if not exists public.talk_activity (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  kind text not null,
  title text not null,
  line text not null default '',
  href text not null default '/plan/talk',
  run_id uuid references public.playbook_runs (id) on delete cascade,
  route text,
  mail_state text not null default 'none',   -- none | pending | sent | skipped
  mail_after timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now()
);
do $$ begin
  alter table public.talk_activity add constraint talk_activity_shape check (
    kind in ('schedule_done','schedule_failed','schedule_waiting','schedule_expired','schedule_limit','schedule_cost')
    and mail_state in ('none','pending','sent','skipped')
    and char_length(title) between 1 and 80 and char_length(line) <= 200 and char_length(href) <= 200
    and (route is null or char_length(route) <= 400)
  );
exception when duplicate_object then null; end $$;
create unique index if not exists talk_activity_run_once on public.talk_activity (run_id, kind) where run_id is not null;
create index if not exists talk_activity_owner_idx on public.talk_activity (owner_hash, created_at desc);
create index if not exists talk_activity_mail_idx on public.talk_activity (mail_after) where mail_state = 'pending';

-- 먼저 하는 제안 — label 은 보이는 글, quote 는 누르면 입력창에 넣는 초안(보내지 않는다). day = 한국 날짜
create table if not exists public.talk_offers (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  day date not null,
  label text not null,
  quote text not null,
  state text not null default 'new',         -- new | seen | accepted | rejected
  liked boolean not null default false,
  impressions integer not null default 0,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
do $$ begin
  alter table public.talk_offers add constraint talk_offers_shape check (
    state in ('new','seen','accepted','rejected')
    and char_length(label) between 1 and 40 and char_length(quote) between 1 and 300 and impressions >= 0
  );
exception when duplicate_object then null; end $$;
create unique index if not exists talk_offers_once on public.talk_offers (owner_hash, day, label);
create index if not exists talk_offers_owner_idx on public.talk_offers (owner_hash, day desc);

-- 알림 설정 — '에이전트가 스스로 한 일'(예약한 일이 끝남 · 실패 메일). 확인이 필요한 일 · 멈춘 일은 끄지 않는다(참고 앱도 작업 알림 끄기 없음)
create table if not exists public.talk_notice_settings (
  owner_hash text primary key,
  system_owned_actions boolean not null default true,
  updated_at timestamptz not null default now()
);

-- RLS: 서비스 열쇠만
alter table public.people enable row level security;
alter table public.playbooks enable row level security;
alter table public.schedules enable row level security;
alter table public.playbook_runs enable row level security;
alter table public.talk_activity enable row level security;
alter table public.talk_offers enable row level security;
alter table public.talk_notice_settings enable row level security;
revoke all on public.people, public.playbooks, public.schedules, public.playbook_runs,
  public.talk_activity, public.talk_offers, public.talk_notice_settings from public, anon, authenticated;
grant all on public.people, public.playbooks, public.schedules, public.playbook_runs,
  public.talk_activity, public.talk_offers, public.talk_notice_settings to service_role;
