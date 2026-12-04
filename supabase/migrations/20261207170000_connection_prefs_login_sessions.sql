-- 연결별 권한 · 공유(명세 03 113 · 118 · 283 · 284줄) + 로그인된 기기(명세 03 228줄 login-devices).
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤(한 개씩), 스위치 AGENT_CONNECTION_SETTINGS_ENABLED · ACCOUNT_PROTECTION_ENABLED 를 켜기 전에.

-- 연결 × 설정 한 칸 — setting 'permission:<행동>' 의 value 는 auto | ask | off, setting 'sharing' 의 value 는 none | by_level.
-- 줄이 없으면 기본(권한 '묻기' · 공유 '말하지 않음'). owner_hash 는 로그인 계정의 가명(대화 · 사업 표와 같은 값).
create table if not exists public.agent_connection_prefs (
  owner_hash    text not null,
  connection_id text not null,
  setting       text not null,
  value         text not null,
  updated_at    timestamptz not null default now(),
  primary key (owner_hash, connection_id, setting)
);
do $$ begin
  alter table public.agent_connection_prefs add constraint agent_connection_prefs_setting check (setting = 'sharing' or setting ~ '^permission:[a-z_]{2,20}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.agent_connection_prefs add constraint agent_connection_prefs_value check (value in ('auto','ask','off','none','by_level'));
exception when duplicate_object then null; end $$;
alter table public.agent_connection_prefs enable row level security;
revoke all on public.agent_connection_prefs from public, anon, authenticated;
grant all on public.agent_connection_prefs to service_role;

-- 로그인된 기기 — 로그인할 때 · 화면을 열 때 이 서버가 적는다. session_id 는 Supabase 로그인 세션 번호(토큰 값이 아니다).
-- revoked_at 이 있으면 그 세션은 다음 요청에서 로그아웃된다(하나 끊기). 다른 기기 모두 끊기는 Supabase 의 others 로그아웃을 쓴다.
create table if not exists public.account_login_sessions (
  session_id   text primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  device_label text not null,                    -- '아이폰 앱' · 'Mac · Chrome' 처럼 사용자 에이전트에서 만든 짧은 이름(원문은 두지 않는다)
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at   timestamptz
);
create index if not exists account_login_sessions_user_idx on public.account_login_sessions (user_id, last_seen_at desc) where revoked_at is null;
alter table public.account_login_sessions enable row level security;
revoke all on public.account_login_sessions from public, anon, authenticated;
grant all on public.account_login_sessions to service_role;
