-- 네이버 톡톡 문의 받기(lib/cs-talktalk) — 2026-12-20. 스위치 CS_TALKTALK_ENABLED 가 꺼져 있으면 읽지도 쓰지도 않는다. 반복 실행 안전.
--   talktalk_connections  홈페이지마다 하나: 받는 주소 열쇠의 해시 · 다시 보여 줄 봉인 사본 · 보내기 키(봉인) · 키 상태 · 마지막으로 받은 때.
--                         열쇠 · 키는 그대로 적지 않는다(봉인 — lib/agent/vault-sealed/crypto.ts, CONNECT_VAULT_KEY).
--   talktalk_threads      손님(톡톡 사용자 값 — 네이버가 준 가명)마다 하나: 나이(만 14세 미만 여부) · AI 안내를 보낸 때 · 거절 · 받은 때 · 답한 때 + AI 초안 칸.
--   talktalk_messages     말 하나하나(받은 말 · 보낸 답 · 파트너센터 상담사 답 · 안내 · 거절 확인). 대화마다 최근 200개만 둔다(lib/cs-talktalk/store.ts).
-- 홈페이지가 지워지거나(탈퇴 · 프로젝트 삭제) 연결을 끊으면 함께 지워진다(on delete cascade).
-- 보관 기간: 답한 뒤 3개월 · 답하지 않은 대화는 마지막 움직임에서 1년(홈페이지 문의와 같다 — lib/cs-talktalk/retention.ts).
create table if not exists public.talktalk_connections (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null unique references public.landing_sites(id) on delete cascade,
  token_hash text not null unique,
  token_sealed jsonb not null,
  key_sealed jsonb,
  key_state text not null default 'none',
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.talktalk_threads (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.talktalk_connections(id) on delete cascade,
  site_id uuid not null references public.landing_sites(id) on delete cascade,
  talk_user text not null,
  age text not null default 'unknown',
  notice_at timestamptz,
  ai_choice text not null default 'notice',
  last_in_at timestamptz,
  last_out_at timestamptz,
  answered_at timestamptz,
  last_text text,
  draft_status text not null default 'none',
  draft text,
  need text not null default 'none',
  reasons jsonb not null default '[]'::jsonb,
  unknown jsonb not null default '[]'::jsonb,
  model text,
  draft_up_to uuid,
  attempts integer not null default 0,
  regenerations integer not null default 0,
  lease_until timestamptz,
  error_code text,
  drafted_at timestamptz,
  sent_at timestamptz,
  sent_edited boolean,
  rev integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, talk_user)
);

create table if not exists public.talktalk_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.talktalk_threads(id) on delete cascade,
  seq bigint generated always as identity,
  dir text not null,
  body text not null,
  ai_ok boolean not null default false,
  created_at timestamptz not null default now()
);

do $$ begin
  alter table public.talktalk_connections add constraint talktalk_connections_key_state_check check (key_state in ('none', 'ok', 'invalid') and char_length(token_hash) = 64);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talktalk_threads add constraint talktalk_threads_values_check check (
    age in ('unknown', 'under14', 'ok') and ai_choice in ('notice', 'refused') and need in ('none', 'owner')
    and draft_status in ('none', 'drafting', 'ready', 'failed', 'skipped')
  );
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talktalk_threads add constraint talktalk_threads_sizes_check check (
    char_length(talk_user) between 1 and 128 and coalesce(char_length(last_text), 0) <= 2000 and coalesce(char_length(draft), 0) <= 2000
    and coalesce(char_length(error_code), 0) <= 40 and coalesce(char_length(model), 0) <= 80
    and attempts >= 0 and regenerations >= 0 and rev >= 0
    and jsonb_typeof(reasons) = 'array' and jsonb_typeof(unknown) = 'array'
  );
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talktalk_messages add constraint talktalk_messages_values_check check (
    dir in ('in', 'out', 'partner', 'notice', 'auto') and char_length(body) <= 4000
  );
exception when duplicate_object then null; end $$;

create index if not exists talktalk_threads_site_idx on public.talktalk_threads (site_id, updated_at desc);
create index if not exists talktalk_threads_answered_idx on public.talktalk_threads (answered_at) where answered_at is not null;
create index if not exists talktalk_messages_thread_idx on public.talktalk_messages (thread_id, seq desc);

alter table public.talktalk_connections enable row level security;
alter table public.talktalk_threads enable row level security;
alter table public.talktalk_messages enable row level security;
revoke all on public.talktalk_connections from public, anon, authenticated;
revoke all on public.talktalk_threads from public, anon, authenticated;
revoke all on public.talktalk_messages from public, anon, authenticated;
grant all on public.talktalk_connections to service_role;
grant all on public.talktalk_threads to service_role;
grant all on public.talktalk_messages to service_role;
