-- 카카오톡 채널 문의 받기(lib/cs-kakao) — 2026-12-20. 스위치 CS_KAKAO_ENABLED 가 꺼져 있으면 읽지도 쓰지도 않는다(보관 정리만 기한대로 돈다). 반복 실행 안전.
--   kakao_connections  홈페이지마다 하나: 받는 주소 열쇠 · 스킬 헤더 비밀 값의 해시와 다시 보여 줄 봉인 사본 · 보내기 키(REST API 키 — 봉인) · 키 상태 ·
--                      처음 받은 봇 번호(그 뒤 다른 봇의 요청은 받지 않는다) · 마지막으로 받은 때.
--                      열쇠 · 비밀 값 · 키는 그대로 적지 않는다(봉인 — lib/agent/vault-sealed/crypto.ts, CONNECT_VAULT_KEY).
--   kakao_threads      손님(botUserKey — 카카오가 봇마다 준 가명)마다 하나: 채널 친구인가 · AI 안내를 보낸 때와 그 안내 판(notice_version — 어느 안내를 보고 골랐는지) ·
--                      고르기(none · consented · refused)와 고른 때(choice_at — 동의를 증명하는 기록) · 동의한 때 ·
--                      받은 때 · 답한 때 + AI 초안 칸 + 보내기 자리(send_lock_until — 한 대화에 보내기는 하나씩).
--   kakao_messages     말 하나하나(받은 말 · 보낸 답 · 안내 · 동의 · 거절 확인). 대화마다 최근 200개만 둔다(lib/cs-kakao/store.ts).
--                      보낸 답은 상태(보냄 · 보내는 중 · 갔는지 모름 · 안 감 — 지우지 못한 확실히 안 간 줄)와 사장님의 한 누름 번호(send_id) ·
--                      카카오가 접수한 요청 번호(task_id — Event API taskId)를 둔다. '보냄'은 이벤트 블록이 우리 스킬로 그 답을 그리러 온 때다.
-- 홈페이지가 지워지거나(탈퇴 · 프로젝트 삭제) 연결을 끊으면 함께 지워진다(on delete cascade).
-- 보관 기간: 답한 뒤 3개월 · 답하지 않은 대화는 마지막 손님 말 · 보낸 답에서 1년(홈페이지 문의와 같다) · 손님 말이 없는 대화는 30일 —
-- 스위치와 상관없이 지운다(lib/cs-kakao/retention.ts). 대화가 이어져도 말마다 같은 기한(kakao_purge_old_messages — 아래).
create table if not exists public.kakao_connections (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null unique references public.landing_sites(id) on delete cascade,
  token_hash text not null unique,
  token_sealed jsonb not null,
  secret_hash text not null,
  secret_sealed jsonb not null,
  key_sealed jsonb,
  key_state text not null default 'none',
  bot_id text,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 대화의 (site_id, connection_id) 겹친 외래키가 가리킬 짝
  unique (site_id, id)
);

create table if not exists public.kakao_threads (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.kakao_connections(id) on delete cascade,
  site_id uuid not null references public.landing_sites(id) on delete cascade,
  kakao_user text not null,
  friend boolean not null default false,
  notice_at timestamptz,
  notice_version text,
  ai_choice text not null default 'none',
  consent_at timestamptz,
  choice_at timestamptz,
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
  unique (connection_id, kakao_user),
  -- 대화의 site_id 는 그 연결의 site_id 와 같다(다른 홈페이지의 연결에 붙은 대화가 생기지 않게 — 톡톡과 같다)
  constraint kakao_threads_site_connection_fkey foreign key (site_id, connection_id) references public.kakao_connections(site_id, id) on delete cascade
);

create table if not exists public.kakao_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.kakao_threads(id) on delete cascade,
  seq bigint generated always as identity,
  dir text not null,
  body text not null,
  ai_ok boolean not null default false,
  state text not null default 'done',
  send_id uuid,
  task_id text,
  created_at timestamptz not null default now()
);

-- 이 파일의 앞 판을 이미 돌린 데이터베이스(미리보기)에도 같은 칸 · 제약 — 여러 번 돌려도 안전
alter table public.kakao_threads add column if not exists notice_version text;
alter table public.kakao_threads add column if not exists choice_at timestamptz;
alter table public.kakao_messages add column if not exists task_id text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kakao_connections_site_id_id_key') then
    alter table public.kakao_connections add constraint kakao_connections_site_id_id_key unique (site_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'kakao_threads_site_connection_fkey') then
    alter table public.kakao_threads add constraint kakao_threads_site_connection_fkey
      foreign key (site_id, connection_id) references public.kakao_connections(site_id, id) on delete cascade;
  end if;
end $$;
-- 바뀐 제약은 지우고 다시 단다(앞 판의 같은 이름 제약이 남지 않게)
alter table public.kakao_threads drop constraint if exists kakao_threads_sizes_check;
alter table public.kakao_messages drop constraint if exists kakao_messages_values_check;

do $$ begin
  alter table public.kakao_connections add constraint kakao_connections_values_check check (
    key_state in ('none', 'ok', 'invalid') and char_length(token_hash) = 64 and char_length(secret_hash) = 64 and coalesce(char_length(bot_id), 0) <= 64
  );
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.kakao_threads add constraint kakao_threads_values_check check (
    ai_choice in ('none', 'consented', 'refused') and need in ('none', 'owner')
    and draft_status in ('none', 'drafting', 'ready', 'failed', 'skipped')
  );
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.kakao_threads add constraint kakao_threads_sizes_check check (
    char_length(kakao_user) between 1 and 128 and coalesce(char_length(last_text), 0) <= 2000 and coalesce(char_length(draft), 0) <= 2000
    and coalesce(char_length(error_code), 0) <= 40 and coalesce(char_length(model), 0) <= 80 and coalesce(char_length(notice_version), 0) <= 40
    and attempts >= 0 and regenerations >= 0 and rev >= 0
    and jsonb_typeof(reasons) = 'array' and jsonb_typeof(unknown) = 'array'
  );
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.kakao_messages add constraint kakao_messages_values_check check (
    dir in ('in', 'out', 'notice', 'auto', 'consent') and char_length(body) <= 4000 and state in ('done', 'sending', 'unknown', 'failed')
    and coalesce(char_length(task_id), 0) <= 128
  );
exception when duplicate_object then null; end $$;
-- 받은 말(in · notice · auto · consent)은 늘 done — 보내는 중 · 갔는지 모름 · 안 감은 보낸 답(out)에만(대조 #966 2차 b12). 두 번 돌려도 같게 지우고 다시
alter table public.kakao_messages drop constraint if exists kakao_messages_received_done_check;
alter table public.kakao_messages add constraint kakao_messages_received_done_check check (dir = 'out' or state = 'done');

create index if not exists kakao_threads_site_idx on public.kakao_threads (site_id, updated_at desc);
create index if not exists kakao_threads_answered_idx on public.kakao_threads (answered_at) where answered_at is not null;
create index if not exists kakao_messages_thread_idx on public.kakao_messages (thread_id, seq desc);
create index if not exists kakao_threads_last_in_idx on public.kakao_threads (last_in_at);
create index if not exists kakao_threads_silent_idx on public.kakao_threads (created_at) where last_in_at is null;
create index if not exists kakao_messages_created_idx on public.kakao_messages (created_at);
-- 같은 누름은 한 줄만(보내기 자리와 함께 두 번 보내기를 막는다)
create unique index if not exists kakao_messages_send_idx on public.kakao_messages (thread_id, send_id) where send_id is not null;

alter table public.kakao_connections enable row level security;
alter table public.kakao_threads enable row level security;
alter table public.kakao_messages enable row level security;
revoke all on public.kakao_connections from public, anon, authenticated;
revoke all on public.kakao_threads from public, anon, authenticated;
revoke all on public.kakao_messages from public, anon, authenticated;
grant all on public.kakao_connections to service_role;
grant all on public.kakao_threads to service_role;
grant all on public.kakao_messages to service_role;
-- 말 순번 — 손님 열쇠(anon · authenticated)로 nextval 을 부르지 못하게
revoke all on sequence public.kakao_messages_seq_seq from public, anon, authenticated;
grant usage, select on sequence public.kakao_messages_seq_seq to service_role;

-- 말 단위 보관 정리(lib/cs-kakao/retention.ts — 홈페이지 문의 · 톡톡과 같은 약속):
--   answered_before(92일 전)보다 먼저 나간 답(손님에게 간 것이 확인된 '보냄' 줄만 — 보내는 중 · 갔는지 모름 · 안 감은 답이 아니다)과 그 앞의 말 모두 ·
--   created_before(365일 전)보다 먼저 만든 말 모두.
-- 한 번에 batch 줄까지. 지운 줄 수를 돌려준다. service_role 만 부른다. 다시 돌려도 안전(create or replace).
create or replace function public.kakao_purge_old_messages(answered_before timestamptz, created_before timestamptz, batch integer default 1000)
returns integer
language sql
security definer
set search_path = ''
as $$
  with answered as (
    select thread_id, max(seq) as upto from public.kakao_messages
    where dir = 'out' and state = 'done' and created_at < answered_before
    group by thread_id
  ), doomed as (
    select m.id from public.kakao_messages m
    left join answered a on a.thread_id = m.thread_id
    where m.created_at < created_before or (a.upto is not null and m.seq <= a.upto)
    limit greatest(1, least(batch, 5000))
  ), gone as (
    delete from public.kakao_messages t using doomed where t.id = doomed.id returning 1
  )
  select count(*)::integer from gone;
$$;
revoke all on function public.kakao_purge_old_messages(timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.kakao_purge_old_messages(timestamptz, timestamptz, integer) to service_role;
