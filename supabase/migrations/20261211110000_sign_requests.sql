-- 자체 서명 링크(lib/sign-link) — 새 표 둘(기존 표는 바꾸지 않는다). 서비스 열쇠로만 접근. 반복 실행 안전.
-- 운영 적용은 사장님 OK 뒤(한 개씩), 스위치 SIGN_LINK_ENABLED 를 켜기 전에. 처리방침 글도 먼저(PR 본문 초안).
--
-- sign_requests  요청 한 줄 = 서명 링크 하나. 토큰은 해시(token_hash, SHA-256 hex)만 — 원래 토큰은 어디에도 없다
--   owner_hash   요청한 계정(식별 해시) · ticket_id 대화 카드 번호(같은 카드로 두 번 만들지 않는다)
--   artifact_id · version · doc_date  모음함 문서와 그린 날(같은 날짜로 다시 그려 지문을 견준다) · doc_hash 원본 PDF SHA-256
--   signer_name  서명할 사람 이름(요청에 적힌 이름 — 받은 사람이 같은 이름을 적어야 서명된다) · sender_name 보낸 사람 표시 이름
--   owner_mark · signer_mark  { name, strokes(정수 좌표 획), at, ip, agent } — 서명 그림 · 접속 IP · 기기 정보 · 시각(서명 확인서에 싣는다)
--   state        waiting · signed · declined · canceled — 서명 · 거절 · 취소는 waiting 에서만(코드가 조건부 갱신)
-- sign_events    열람 · 서명 · 거절 · 취소 · 새 링크 · 모음함 저장 기록(덧붙이기만) — 시각 · IP · 기기 정보
-- 탈퇴하면 그 계정의 요청을 지운다(lib/account-delete.ts — 기록은 따라 지워짐).
create table if not exists public.sign_requests (
  id                 text primary key,
  token_hash         text not null,
  owner_hash         text not null,
  ticket_id          text not null,
  artifact_id        text not null,
  version            integer not null,
  title              text not null,
  doc_date           date not null,
  doc_hash           text not null,
  doc_bytes          integer not null,
  pages              integer not null default 1,
  signer_name        text not null,
  sender_name        text not null default '',
  owner_mark         jsonb,
  state              text not null default 'waiting',
  created_at         timestamptz not null default now(),
  expires_at         timestamptz not null,
  opened_at          timestamptz,
  signer_mark        jsonb,
  declined_at        timestamptz,
  decline_reason     text,
  canceled_at        timestamptz,
  signed_hash        text,
  signed_bytes       integer,
  signed_artifact_id text
);
do $$ begin
  alter table public.sign_requests add constraint sign_requests_state check (state in ('waiting', 'signed', 'declined', 'canceled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sign_requests add constraint sign_requests_hashes check (token_hash ~ '^[0-9a-f]{64}$' and doc_hash ~ '^[0-9a-f]{64}$' and (signed_hash is null or signed_hash ~ '^[0-9a-f]{64}$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sign_requests add constraint sign_requests_names check (char_length(signer_name) between 1 and 30 and char_length(sender_name) <= 30 and char_length(title) between 1 and 200);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sign_requests add constraint sign_requests_reason check (decline_reason is null or decline_reason in ('content', 'not_me', 'later', 'other'));
exception when duplicate_object then null; end $$;
do $$ begin
  -- 서명 그림 크기 상한(획 1500점 · 기기 정보 200자 — 코드가 먼저 막고, 표도 크기로 한 번 더)
  alter table public.sign_requests add constraint sign_requests_marks check ((owner_mark is null or pg_column_size(owner_mark) < 40000) and (signer_mark is null or pg_column_size(signer_mark) < 40000));
exception when duplicate_object then null; end $$;
create unique index if not exists sign_requests_token_hash on public.sign_requests (token_hash);
create unique index if not exists sign_requests_owner_ticket on public.sign_requests (owner_hash, ticket_id);
create index if not exists sign_requests_owner on public.sign_requests (owner_hash, created_at desc);
alter table public.sign_requests enable row level security;
revoke all on public.sign_requests from public, anon, authenticated;
grant all on public.sign_requests to service_role;

create table if not exists public.sign_events (
  id          bigint generated always as identity primary key,
  request_id  text not null references public.sign_requests (id) on delete cascade,
  kind        text not null,
  at          timestamptz not null default now(),
  ip          text not null default '',
  agent       text not null default ''
);
do $$ begin
  alter table public.sign_events add constraint sign_events_kind check (kind in ('created', 'owner_signed', 'relinked', 'opened', 'signed', 'declined', 'canceled', 'saved'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sign_events add constraint sign_events_sizes check (char_length(ip) <= 45 and char_length(agent) <= 200);
exception when duplicate_object then null; end $$;
create index if not exists sign_events_request on public.sign_events (request_id, at);
alter table public.sign_events enable row level security;
revoke all on public.sign_events from public, anon, authenticated;
grant all on public.sign_events to service_role;
