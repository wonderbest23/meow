-- 네이버 톡톡 문의 받기(lib/cs-talktalk) — 2026-12-20. 스위치 CS_TALKTALK_ENABLED 가 꺼져 있으면 읽지도 쓰지도 않는다. 반복 실행 안전.
--   talktalk_connections  홈페이지마다 하나: 받는 주소 열쇠의 해시 · 다시 보여 줄 봉인 사본 · 보내기 키(봉인) · 키 상태 · 마지막으로 받은 때.
--                         열쇠 · 키는 그대로 적지 않는다(봉인 — lib/agent/vault-sealed/crypto.ts, CONNECT_VAULT_KEY).
--   talktalk_threads      손님(톡톡 사용자 값 — 네이버가 준 가명)마다 하나: 나이(만 14세 미만 여부) · AI 안내를 보낸 때 · 거절 · 받은 때 · 답한 때
--                         · 마지막 손님 말이 상담사 응대 중(standby)이었나 + AI 초안 칸 + 보내기 자리(send_lock_until — 한 대화에 보내기는 하나씩).
--   talktalk_messages     말 하나하나(받은 말 · 보낸 답 · 파트너센터 상담사 답 · 안내 · 거절 확인). 대화마다 최근 200개만 둔다(lib/cs-talktalk/store.ts).
--                         보낸 답은 상태(보냄 · 보내는 중 · 갔는지 모름)와 사장님의 한 누름 번호(send_id — 같은 누름은 다시 보내지 않는다)를 둔다.
-- 홈페이지가 지워지거나(탈퇴 · 프로젝트 삭제) 연결을 끊으면 함께 지워진다(on delete cascade).
-- 보관 기간: 답한 뒤 3개월 · 답하지 않은 대화는 마지막 손님 말 · 보낸 답에서 1년(홈페이지 문의와 같다) · 손님 말이 없는 대화는 30일 —
-- 스위치와 상관없이 지운다(lib/cs-talktalk/retention.ts). 대화가 이어져도 말마다 같은 기한(talktalk_purge_old_messages — 아래).
create table if not exists public.talktalk_connections (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null unique references public.landing_sites(id) on delete cascade,
  token_hash text not null unique,
  token_sealed jsonb not null,
  key_sealed jsonb,
  key_state text not null default 'none',
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 대화의 홈페이지가 그 연결의 홈페이지와 같게(talktalk_threads 의 겹친 외래 키가 가리킨다)
  constraint talktalk_connections_site_id_id_key unique (site_id, id)
);

create table if not exists public.talktalk_threads (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.talktalk_connections(id) on delete cascade,
  site_id uuid not null references public.landing_sites(id) on delete cascade,
  talk_user text not null,
  age text not null default 'unknown',
  notice_at timestamptz,
  ai_choice text not null default 'notice',
  last_standby boolean not null default false,
  send_lock_until timestamptz,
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
  unique (connection_id, talk_user),
  -- 대화의 site_id 는 그 연결의 site_id 와 같다(다른 홈페이지의 연결에 붙은 대화가 생기지 않게)
  constraint talktalk_threads_site_connection_fkey foreign key (site_id, connection_id) references public.talktalk_connections(site_id, id) on delete cascade
);

create table if not exists public.talktalk_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.talktalk_threads(id) on delete cascade,
  seq bigint generated always as identity,
  dir text not null,
  body text not null,
  ai_ok boolean not null default false,
  -- 받은 글 전체(자르기 전)가 민감했다 — body 는 1,000자로 잘려 있어 초안은 이 칸으로 건너뛴다
  sensitive boolean not null default false,
  state text not null default 'done',
  send_id uuid,
  echoed boolean not null default false,
  created_at timestamptz not null default now()
);

-- 이 파일을 먼저 돌린 데이터베이스(미리보기)에도 같은 칸 — 여러 번 돌려도 안전
alter table public.talktalk_threads add column if not exists last_standby boolean not null default false;
alter table public.talktalk_threads add column if not exists send_lock_until timestamptz;
alter table public.talktalk_messages add column if not exists state text not null default 'done';
alter table public.talktalk_messages add column if not exists send_id uuid;
alter table public.talktalk_messages add column if not exists echoed boolean not null default false;
alter table public.talktalk_messages add column if not exists sensitive boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'talktalk_connections_site_id_id_key') then
    alter table public.talktalk_connections add constraint talktalk_connections_site_id_id_key unique (site_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'talktalk_threads_site_connection_fkey') then
    alter table public.talktalk_threads add constraint talktalk_threads_site_connection_fkey
      foreign key (site_id, connection_id) references public.talktalk_connections(site_id, id) on delete cascade;
  end if;
end $$;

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
do $$ begin
  alter table public.talktalk_messages add constraint talktalk_messages_state_check check (state in ('done', 'sending', 'unknown'));
exception when duplicate_object then null; end $$;

create index if not exists talktalk_threads_site_idx on public.talktalk_threads (site_id, updated_at desc);
create index if not exists talktalk_threads_answered_idx on public.talktalk_threads (answered_at) where answered_at is not null;
create index if not exists talktalk_messages_thread_idx on public.talktalk_messages (thread_id, seq desc);
-- 보관 정리(lib/cs-talktalk/retention.ts) — 마지막 손님 말 · 손님 말 없는 대화의 만든 때
create index if not exists talktalk_threads_last_in_idx on public.talktalk_threads (last_in_at);
create index if not exists talktalk_threads_silent_idx on public.talktalk_threads (created_at) where last_in_at is null;
-- 말 단위 보관 정리(lib/cs-talktalk/retention.ts) — 만든 때
create index if not exists talktalk_messages_created_idx on public.talktalk_messages (created_at);
-- 같은 누름은 한 줄만(보내기 자리와 함께 두 번 보내기를 막는다)
create unique index if not exists talktalk_messages_send_idx on public.talktalk_messages (thread_id, send_id) where send_id is not null;

alter table public.talktalk_connections enable row level security;
alter table public.talktalk_threads enable row level security;
alter table public.talktalk_messages enable row level security;
revoke all on public.talktalk_connections from public, anon, authenticated;
revoke all on public.talktalk_threads from public, anon, authenticated;
revoke all on public.talktalk_messages from public, anon, authenticated;
grant all on public.talktalk_connections to service_role;
grant all on public.talktalk_threads to service_role;
grant all on public.talktalk_messages to service_role;
-- 이 파일이 만든 순번(talktalk_messages.seq identity)도 손님 열쇠(anon · authenticated)로는 쓸 수 없다(대조 4차 11)
revoke all on sequence public.talktalk_messages_seq_seq from public, anon, authenticated;
grant all on sequence public.talktalk_messages_seq_seq to service_role;

-- 말 단위 보관 정리(lib/cs-talktalk/retention.ts — 홈페이지 문의와 같은 약속):
--   answered_before(92일 전)보다 먼저 나간 답(우리 답 · 상담사 답)과 그 앞의 말 모두 — 답이 나간 지 92일이 지났다.
--     나간 답은 보냄(done — 보낸 답 · echo 로 확인된 답)만 센다. 보내는 중 · 갔는지 모름인 줄은 답이 아니라 1년 기한을 따른다
--   created_before(365일 전)보다 먼저 만든 말 모두 — 답이 없었어도 1년
-- 한 번에 batch 줄까지. 지운 줄 수를 돌려준다. service_role 만 부른다. 다시 돌려도 안전(create or replace).
create or replace function public.talktalk_purge_old_messages(answered_before timestamptz, created_before timestamptz, batch integer default 1000)
returns integer
language sql
security definer
set search_path = ''
as $$
  with answered as (
    select thread_id, max(seq) as upto from public.talktalk_messages
    where dir in ('out', 'partner') and created_at < answered_before and state = 'done'
    group by thread_id
  ), doomed as (
    select m.id from public.talktalk_messages m
    left join answered a on a.thread_id = m.thread_id
    where m.created_at < created_before or (a.upto is not null and m.seq <= a.upto)
    limit greatest(1, least(batch, 5000))
  ), gone as (
    delete from public.talktalk_messages t using doomed where t.id = doomed.id returning 1
  )
  select count(*)::integer from gone;
$$;
revoke all on function public.talktalk_purge_old_messages(timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.talktalk_purge_old_messages(timestamptz, timestamptz, integer) to service_role;
