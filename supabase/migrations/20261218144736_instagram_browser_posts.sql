-- 인스타그램에 대신 올리기 · 브라우저 제어 길(lib/instagram/browser.ts) — 올릴 글(바로 · 예약). 스위치 INSTAGRAM_BROWSER_POST_ENABLED 가 켜졌을 때만 쓴다.
-- 로그인 상태는 여기 없다(손님이 앱 연결에서 맡긴 금고에 있다). 사진은 공개 보관소 경로만 두고, 올린 뒤 · 실패 뒤 비운다. 서비스 역할만 읽고 쓴다.
-- 여러 번 돌려도 같은 결과다.

create table if not exists public.instagram_browser_posts (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  user_id uuid not null,                            -- 예약 실행(손님이 없는 차례)이 그 계정의 문 · 동의를 다시 본다
  caption text not null default '',
  image_paths jsonb not null default '[]'::jsonb,   -- 공개 보관소 경로(올린 뒤 · 실패 뒤 비운다)
  image_urls jsonb not null default '[]'::jsonb,
  publish_at timestamptz not null,
  claimed_until timestamptz,
  status text not null default 'scheduled',         -- scheduled | running | published | failed
  attempts integer not null default 0,
  started_at timestamptz,                           -- 서버 브라우저 시작을 요청한 때(요청 전에 적는다 — 답이 늦어도 다시 띄우지 않는다)
  run_id text,                                      -- 올리는 서버 브라우저 일
  error_code text,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
do $$ begin
  alter table public.instagram_browser_posts add constraint instagram_browser_posts_shape check (
    status in ('scheduled','running','published','failed') and attempts between 0 and 20
    and char_length(owner_hash) between 16 and 128 and char_length(caption) <= 2200
    and jsonb_typeof(image_paths) = 'array' and jsonb_array_length(image_paths) <= 10
    and jsonb_typeof(image_urls) = 'array' and jsonb_array_length(image_urls) between 1 and 10
    and (run_id is null or run_id ~ '^[A-Za-z0-9_-]{1,80}$') and (error_code is null or error_code ~ '^[A-Z_]{1,40}$')
  );
exception when duplicate_object then null; end $$;
create index if not exists instagram_browser_posts_due_idx on public.instagram_browser_posts (publish_at) where status in ('scheduled','running');
create index if not exists instagram_browser_posts_owner_idx on public.instagram_browser_posts (owner_hash, created_at desc);

alter table public.instagram_browser_posts enable row level security;
revoke all on public.instagram_browser_posts from public, anon, authenticated;
grant all on public.instagram_browser_posts to service_role;
