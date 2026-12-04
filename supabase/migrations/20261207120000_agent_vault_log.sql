-- 금고 사용 기록(2026-12-07, 운영 적용은 사장님 OK 뒤 · 그때까지 AGENT_VAULT_LOG_ENABLED 꺼짐).
-- 근거: 참고 앱 금고의 사용 기록(명세 03 의 3-6 · 규칙 R13~R17) — 금고 값을 쓰기 '전에' 한 줄, 기록이 안 되면 금고를 쓰지 않는다.
-- 한 줄 = 손님 가명(작업 서버 열쇠로 만든 32자) · 시각 · 사건 · 행동 종류 · 사이트 host · (요청이면) 방식 · 경로 · 채운 칸 이름 · 맥락 · 작업 번호.
-- 값 · 메일 본문 · 결과 · 쿼리 문자열은 없다(lib/agent/vault-log.ts cleanVaultLog 가 아는 칸만 고른다).
-- 고치는 길이 없다: 서비스 역할도 넣기 · 읽기만. 지우기는 탈퇴용 함수 agent_vault_log_forget 하나뿐(lib/account-delete.ts).
-- (1단계는 '못 지우는 저장소'를 약속하지 않는다 — 운영자는 지울 수 있다는 것을 손님에게 그대로 알린다, R17). 반복 실행 안전.
create table if not exists public.agent_vault_log (
  id bigint generated always as identity primary key,
  owner text not null,
  at timestamptz not null default now(),
  event text not null,
  action text not null,
  host text not null default '',
  method text,
  path text,
  field text,
  context text,
  run_id text
);
do $$ begin
  alter table public.agent_vault_log add constraint agent_vault_log_owner check (owner ~ '^[A-Za-z0-9_-]{32}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.agent_vault_log add constraint agent_vault_log_sizes check (char_length(host) <= 106 and char_length(coalesce(path, '')) <= 200 and char_length(coalesce(run_id, '')) <= 80);
exception when duplicate_object then null; end $$;
create index if not exists agent_vault_log_owner_at on public.agent_vault_log (owner, at desc);

alter table public.agent_vault_log enable row level security;
revoke all on public.agent_vault_log from public, anon, authenticated, service_role;
grant select, insert on public.agent_vault_log to service_role;

create or replace function public.agent_vault_log_forget(p_owner text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.agent_vault_log where owner = p_owner;
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke all on function public.agent_vault_log_forget(text) from public, anon, authenticated;
grant execute on function public.agent_vault_log_forget(text) to service_role;
