-- 서버 금고(웹 손님) 접근 허락(2026-12-07, 운영 적용은 사장님 OK 뒤 · 그때까지 AGENT_VAULT_ACCESS_ENABLED 꺼짐).
-- 근거: 참고 앱 금고의 허락 규칙(명세 03 R7~R12 · 3-3 1단계 1-c · 1-d). 계정마다 허락 상태는 하나 — #602 의 표 agent_vault_delegation(기간 · 끄기 · 다시 켜기)에
-- 서버 금고 칸 셋을 더한다: 작업 서버 가명(금고 API 가 가명으로 찾는다) · 마지막 갱신(오늘창업을 연 때) · 끝나는 때(갱신 + 기간).
-- 이 칸들에는 비밀이 없다(가명 · 시각). 20261206130000_vault_device_keys.sql 뒤에 돈다. 반복 실행 안전.
alter table public.agent_vault_delegation add column if not exists owner_alias text;
alter table public.agent_vault_delegation add column if not exists server_renewed_at timestamptz;
alter table public.agent_vault_delegation add column if not exists server_not_after timestamptz;
create unique index if not exists agent_vault_delegation_owner_alias on public.agent_vault_delegation (owner_alias) where owner_alias is not null;
