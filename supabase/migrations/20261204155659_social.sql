-- 사람끼리 · 가입 · 프로필(lib/social) — 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤, 스위치 SOCIAL_ENABLED 를 켜기 전에.
-- social_profiles: 주인(가명) 하나에 한 줄. public_id 는 남에게 보이는 번호(가명을 내보내지 않으려고). handle 은 유일.
create table if not exists public.social_profiles (
  owner_hash text primary key,
  public_id  uuid not null unique,
  handle     text unique check (handle is null or handle ~ '^[a-z0-9_.]{3,20}$'),
  phone_hash text,
  doc        jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists social_profiles_phone_hash on public.social_profiles (phone_hash) where phone_hash is not null;
-- social_edges: 둘 사이 한 줄(friend · request · block · chat_request · report · meeting · room:<종류> · invite). (보낸 쪽, 받는 쪽, 종류)마다 하나
create table if not exists public.social_edges (
  id         uuid primary key default gen_random_uuid(),
  from_owner text not null,
  to_owner   text not null,
  kind       text not null check (char_length(kind) <= 40),
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (from_owner, to_owner, kind)
);
create index if not exists social_edges_to on public.social_edges (to_owner, kind);
alter table public.social_profiles enable row level security;
alter table public.social_edges enable row level security;
revoke all on public.social_profiles, public.social_edges from public, anon, authenticated;
grant all on public.social_profiles, public.social_edges to service_role;
