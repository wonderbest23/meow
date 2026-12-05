-- projects 표를 손님 쪽에서 직접 고치지 못하게 막는다 (2026-12-05 보안 점검)
--
-- 0001_service_core.sql 의 "owners update projects" 정책이 남아 있어서, 로그인한 사람이 Supabase 에 직접 요청하면
-- 자기 줄의 payment_status · opportunity 를 바꿔 결제 확인(lib/project-ai-access.ts)을 건너뛸 수 있었다.
-- 앱은 projects 를 모두 서버에서 운영 키(service role)로만 읽고 쓴다(scripts/db-client-write-lockdown.test.ts (c)) —
-- 손님 쪽에서 읽을 일도 없으니 다른 표(0014 · 0015 …)처럼 anon · authenticated 의 권한을 모두 거둔다. service_role 은 그대로.
-- "owners read projects"(읽기 정책)는 권한이 없어 쓰이지 않지만 지우지 않는다(데이터 · 다른 표 정책은 건드리지 않는다).

drop policy if exists "owners update projects" on public.projects;

revoke all on table public.projects from anon, authenticated;
