-- 계정 보호(lib/account-security) — 주인(가명) 하나에 문서 하나: 확인한 전화번호(봉인 · 가린 번호 · 번호 해시) · 인증 앱(봉인된 비밀 글 · 복구 코드 해시) · 나라 · 마지막 초기화.
-- 로그인된 기기: auth.sessions 를 읽고 지우는 함수 셋(서비스 열쇠만). 지우면 그 세션의 갱신 토큰도 끊긴다(auth.refresh_tokens.session_id 가 cascade).
-- 반복 실행 안전. 운영 적용은 사장님 OK 뒤, 스위치 ACCOUNT_SECURITY_ENABLED 를 켜기 전에.
create table if not exists public.account_security_docs (
  owner_hash text primary key,
  doc        jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
-- 전화번호 로그인이 번호 해시로 계정을 찾는다(원문 번호는 저장하지 않는다)
create index if not exists account_security_docs_phone_idx on public.account_security_docs ((doc->>'phoneHash')) where doc->>'phoneHash' is not null;
alter table public.account_security_docs enable row level security;
revoke all on public.account_security_docs from public, anon, authenticated;
grant all on public.account_security_docs to service_role;

create or replace function public.account_login_sessions(p_user uuid)
returns table (id uuid, created_at timestamptz, updated_at timestamptz, user_agent text)
language sql security definer set search_path = '' as $$
  select s.id, s.created_at, s.updated_at, s.user_agent from auth.sessions s
  where s.user_id = p_user order by s.updated_at desc nulls last limit 20
$$;
create or replace function public.account_revoke_session(p_user uuid, p_session uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from auth.sessions where user_id = p_user and id = p_session;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.account_revoke_other_sessions(p_user uuid, p_keep uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from auth.sessions where user_id = p_user and (p_keep is null or id <> p_keep);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.account_login_sessions(uuid) from public, anon, authenticated;
revoke all on function public.account_revoke_session(uuid, uuid) from public, anon, authenticated;
revoke all on function public.account_revoke_other_sessions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.account_login_sessions(uuid) to service_role;
grant execute on function public.account_revoke_session(uuid, uuid) to service_role;
grant execute on function public.account_revoke_other_sessions(uuid, uuid) to service_role;
