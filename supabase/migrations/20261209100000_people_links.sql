-- 친구(계정끼리) · 사람별 공개 범위 · 한 사람 막기 — 새 표 하나(기존 표는 바꾸지 않는다). lib/people/friends.ts
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤(한 개씩), 스위치 PEOPLE_FRIENDS_ENABLED 를 켜기 전에.
--
-- 줄 하나 = 한 계정(owner_hash)이 본 다른 한 계정(peer_hash). 친구가 되면 두 줄(양쪽)이 함께 바뀐다.
--   state      sent 보낸 요청 · received 받은 요청 · friends 친구 · blocked 내가 막음(막으면 상대 쪽 줄은 지운다)
--   peer_name  내가 보는 상대 이름(상대가 요청 · 초대 때 적은 이름, 1~40자) — 메일 · 전화 같은 연락처는 두지 않는다
--   level      상대에게 내 AI 가 나에 대해 말하는 범위 1~4(기본 가장 좁은 1)
--   brief      이 사람에게 내 AI 가 말하지 말 것(내가 적은 한 마디, 300자까지 · 친구에게만 · 막으면 지운다) — 상대 화면에는 가지 않는다
-- 탈퇴하면 owner_hash · peer_hash 어느 쪽이든 그 계정 줄을 지운다(lib/account-delete.ts).
create table if not exists public.people_links (
  owner_hash text not null,
  peer_hash  text not null,
  state      text not null,
  peer_name  text not null,
  level      smallint not null default 1,
  brief      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_hash, peer_hash)
);
do $$ begin
  alter table public.people_links add constraint people_links_state check (state in ('sent', 'received', 'friends', 'blocked'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.people_links add constraint people_links_level check (level between 1 and 4);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.people_links add constraint people_links_name check (char_length(peer_name) between 1 and 40);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.people_links add constraint people_links_brief check (char_length(brief) <= 300);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.people_links add constraint people_links_not_self check (owner_hash <> peer_hash);
exception when duplicate_object then null; end $$;
create index if not exists people_links_peer_hash on public.people_links (peer_hash);
alter table public.people_links enable row level security;
revoke all on public.people_links from public, anon, authenticated;
grant all on public.people_links to service_role;
