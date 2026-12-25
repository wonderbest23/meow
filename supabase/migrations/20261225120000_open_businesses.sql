-- 열린 사업 — 사람들이 올린 사업과 고칠 점, 신고가 있던 채 내린 자리(새 표 셋). lib/open/open-store.ts
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤(한 개씩), 적용한 다음 스위치 OPEN_BUSINESSES_ENABLED=1.
-- 적용 전(스위치 꺼짐)에는 '사람들' 칸 · 올리기 · 길이 모두 없다 — 앱은 그대로 돈다.
--
-- open_businesses   줄 하나 = 사람이 올린 사업 하나. 사람 이름 · 연락처 · 가게 주소 칸이 없다(지역은 시 · 도까지)
--   owner_hash  올린 계정의 해시(화면 · 열린 자료로 나가지 않는다)
--   from_id     어느 사업에서 시작했나 — 우리 예시는 sample:<번호>, 사람들 사업은 그 id(내려가도 그대로 둔다 — 화면은 열린 것만 잇는다)
--   state       open 보임 · held 서로 다른 계정 셋이 신고해 운영팀이 볼 때까지 내려감
--   reporters   신고한 계정 표시(그 사업에서만 뜻이 있는 짧은 해시 — 계정 해시가 아니다)
-- open_suggestions  줄 하나 = 고칠 점 하나. 사업을 내리면 같이 지워진다
--   state       new 새 제안 · used 올린 사람이 반영함 · hidden 올린 사람이 숨김
--   held        신고로 가려짐 — state 와 따로 두어, 되돌리면 반영 · 숨김이 그대로 남는다
-- open_closed       줄 하나 = 신고가 있던 채 내린(또는 운영팀이 지운) 사업의 자리. 글은 없다 — 같은 글을 다시 올리면 신고가 이어지게
--   id          내린 사업의 번호 · prints 같은 계정의 같은 글인지 알아볼 표시(되돌려 읽을 수 없다)
--   state       open · held 내릴 때의 처지 · removed 운영팀이 지움(다시 올릴 수 없다)
-- 탈퇴하면 그 계정이 올린 사업과 적은 고칠 점, 내린 자리를 모두 지운다(lib/account-delete.ts).
create table if not exists public.open_businesses (
  id         text primary key,
  owner_hash text not null,
  name       text not null,
  category   text not null,
  stage      text not null,
  region     text not null,
  line       text not null,
  cost_band  text,
  learned    text not null default '',
  from_id    text,
  state      text not null default 'open',
  reporters  text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.open_suggestions (
  id          text primary key,
  business_id text not null references public.open_businesses (id) on delete cascade,
  owner_hash  text not null,
  text        text not null,
  state       text not null default 'new',
  held        boolean not null default false,
  reporters   text[] not null default '{}',
  created_at  timestamptz not null default now()
);
create table if not exists public.open_closed (
  id         text primary key,
  owner_hash text not null,
  prints     text[] not null,
  state      text not null,
  reporters  text[] not null default '{}',
  closed_at  timestamptz not null default now()
);
do $$ begin
  alter table public.open_businesses add constraint open_businesses_state check (state in ('open', 'held'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.open_businesses add constraint open_businesses_size check (char_length(name) between 1 and 40 and char_length(line) between 1 and 60 and char_length(learned) <= 300);
exception when duplicate_object then null; end $$;
-- 앞 꼴의 표가 이미 있는 시험용 DB — 가려짐을 새 칸으로 옮기고 처지의 허용 값을 다시 건다(운영에는 이 표가 없었다)
alter table public.open_suggestions add column if not exists held boolean not null default false;
alter table public.open_suggestions drop constraint if exists open_suggestions_state;
update public.open_suggestions set held = true, state = 'new' where state = 'held';
do $$ begin
  alter table public.open_suggestions add constraint open_suggestions_state check (state in ('new', 'used', 'hidden'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.open_closed add constraint open_closed_state check (state in ('open', 'held', 'removed'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.open_suggestions add constraint open_suggestions_size check (char_length(text) between 1 and 200);
exception when duplicate_object then null; end $$;
create index if not exists open_businesses_updated_at on public.open_businesses (state, updated_at desc);
-- 두 번 눌러도 하나만 — 같은 계정의 똑같은 글은 한 줄
create unique index if not exists open_businesses_same_text on public.open_businesses (owner_hash, name, line, learned);
create index if not exists open_businesses_owner_hash on public.open_businesses (owner_hash);
create index if not exists open_suggestions_business_id on public.open_suggestions (business_id, created_at desc);
create index if not exists open_suggestions_owner_hash on public.open_suggestions (owner_hash);
alter table public.open_businesses enable row level security;
create index if not exists open_closed_owner_hash on public.open_closed (owner_hash);
alter table public.open_suggestions enable row level security;
alter table public.open_closed enable row level security;
revoke all on public.open_businesses, public.open_suggestions, public.open_closed from public, anon, authenticated;
grant all on public.open_businesses, public.open_suggestions, public.open_closed to service_role;
-- 신고 표(있을 때만)가 새 대상 두 가지를 받게 — 허용 값만 늘린다(줄은 바꾸지 않는다)
do $$ begin
  if to_regclass('public.content_reports') is not null then
    alter table public.content_reports drop constraint if exists content_reports_target_kind;
    alter table public.content_reports add constraint content_reports_target_kind check (target_kind in ('friend', 'invite', 'homepage', 'business', 'suggestion'));
  end if;
end $$;
