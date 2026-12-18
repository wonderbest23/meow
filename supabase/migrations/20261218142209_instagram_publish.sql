-- 인스타그램에 대신 올리기(lib/instagram) — 연결(봉인한 연결 열쇠) · 올릴 글(바로 · 예약). 스위치 INSTAGRAM_PUBLISH_ENABLED 가 켜졌을 때만 쓴다.
-- 열쇠는 봉인한 봉투(envelope: AES-256-GCM · 워커 비밀값 CONNECT_VAULT_KEY)로만 둔다 — 평문 칸이 없다. 두 표 모두 서비스 역할만 읽고 쓴다.
-- 여러 번 돌려도 같은 결과다.

create table if not exists public.instagram_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null unique,             -- 계정 하나에 연결 하나
  ig_user_id text not null,                    -- 인스타그램 프로 계정 번호(올릴 때 쓰는 주소 칸)
  username text,
  envelope jsonb not null,                     -- 봉인한 연결 열쇠
  token_expires_at timestamptz not null,       -- 60일 열쇠가 끝나는 때
  refreshed_at timestamptz not null default now(),
  needs_reconnect boolean not null default false,
  created_at timestamptz not null default now()
);
do $$ begin
  alter table public.instagram_accounts add constraint instagram_accounts_shape check (
    char_length(owner_hash) between 16 and 128 and ig_user_id ~ '^[0-9]{1,40}$'
    and (username is null or char_length(username) <= 30) and octet_length(envelope::text) <= 8192
  );
exception when duplicate_object then null; end $$;
create index if not exists instagram_accounts_refresh_idx on public.instagram_accounts (token_expires_at) where needs_reconnect = false;

-- 올릴 글 — 5분 예약 실행이 publish_at 이 지난 scheduled 줄을 claimed_until 로 한 번만 집는다.
create table if not exists public.instagram_posts (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  account_id uuid not null references public.instagram_accounts (id) on delete cascade,
  caption text not null default '',
  image_paths jsonb not null default '[]'::jsonb,   -- 공개 보관소 경로(올린 뒤 · 실패 뒤 비운다)
  image_urls jsonb not null default '[]'::jsonb,
  publish_at timestamptz not null,
  claimed_until timestamptz,
  status text not null default 'scheduled',         -- scheduled | published | failed
  attempts integer not null default 0,
  container_id text,                                -- 인스타그램 그릇 번호(있으면 새로 만들지 않고 상태부터 읽는다)
  child_ids jsonb not null default '[]'::jsonb,
  media_id text,
  permalink text,
  error_code text,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
do $$ begin
  alter table public.instagram_posts add constraint instagram_posts_shape check (
    status in ('scheduled','published','failed') and attempts between 0 and 20
    and char_length(owner_hash) between 16 and 128 and char_length(caption) <= 2200
    and jsonb_typeof(image_paths) = 'array' and jsonb_array_length(image_paths) <= 10
    and jsonb_typeof(image_urls) = 'array' and jsonb_array_length(image_urls) between 1 and 10
    and jsonb_typeof(child_ids) = 'array' and jsonb_array_length(child_ids) <= 10
    and (container_id is null or container_id ~ '^[0-9]{1,40}$') and (media_id is null or media_id ~ '^[0-9]{1,40}$')
    and (permalink is null or char_length(permalink) <= 300) and (error_code is null or error_code ~ '^[A-Z_]{1,40}$')
  );
exception when duplicate_object then null; end $$;
create index if not exists instagram_posts_due_idx on public.instagram_posts (publish_at) where status = 'scheduled';
create index if not exists instagram_posts_owner_idx on public.instagram_posts (owner_hash, created_at desc);

alter table public.instagram_accounts enable row level security;
alter table public.instagram_posts enable row level security;
revoke all on public.instagram_accounts, public.instagram_posts from public, anon, authenticated;
grant all on public.instagram_accounts, public.instagram_posts to service_role;
