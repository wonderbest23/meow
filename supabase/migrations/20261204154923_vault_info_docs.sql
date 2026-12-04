-- 금고의 주소 · 전화번호 · 카드 이름표(lib/vault-info) — 주인(가명) 하나에 문서 하나. 내용은 줄마다 봉인된 암호문(PROFILE_VAULT_KEY)이고, 평문은 이름표 · 가린 힌트뿐.
-- 카드 번호 · 유효기간 · CVC 는 받지 않는다(카드 줄은 이름 · 카드사 · 끝 4자리 메모). 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤, 스위치 VAULT_INFO_ENABLED 를 켜기 전에.
create table if not exists public.vault_info_docs (
  owner_hash text primary key,
  doc        jsonb not null default '{"items":[]}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.vault_info_docs enable row level security;
revoke all on public.vault_info_docs from public, anon, authenticated;
grant all on public.vault_info_docs to service_role;
