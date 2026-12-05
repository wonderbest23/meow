-- AI 캐릭터 · 놀이(lib/character) — 주인(가명) 하나에 문서 하나: 이름 · 모습 · 글자 몸 · 색 · 레벨 · 놀이 점수(젤리 — 돈이 아니다) · 3D 자료 상태.
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤, 스위치 CHARACTER_ENABLED 를 켜기 전에.
create table if not exists public.character_docs (
  owner_hash text primary key,
  doc        jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.character_docs enable row level security;
revoke all on public.character_docs from public, anon, authenticated;
grant all on public.character_docs to service_role;
