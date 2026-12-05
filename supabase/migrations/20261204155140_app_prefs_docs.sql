-- 앱 설정(lib/app-prefs) — 주인(가명) 하나에 문서 하나: 언어 · 탭 순서 · 닫은 안내 · 본 표시 · 대화방(알림 · 고정 · 보관 · 이름) · 보낸 신고 요약.
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤, 스위치 APP_PREFS_ENABLED 를 켜기 전에.
create table if not exists public.app_prefs_docs (
  owner_hash text primary key,
  doc        jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_prefs_docs enable row level security;
revoke all on public.app_prefs_docs from public, anon, authenticated;
grant all on public.app_prefs_docs to service_role;
