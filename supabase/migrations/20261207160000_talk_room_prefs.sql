-- 사업(대화)별 알림 끄기(명세 04 143줄 set_room_notifications(room_id, muted)).
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤(한 개씩), 스위치 TALK_ROOM_MUTE_ENABLED 를 켜기 전에.

-- 줄 하나 = 끈 방 하나(켜면 줄을 지운다 — 기본이 켜짐). plan_key 는 사업 번호, 사업 전 대화는 'new'(talk_threads.plan_key 와 같은 값).
create table if not exists public.talk_room_prefs (
  owner_hash text not null,
  plan_key   text not null,
  muted      boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (owner_hash, plan_key)
);
do $$ begin
  alter table public.talk_room_prefs add constraint talk_room_prefs_plan_key check (plan_key ~ '^[A-Za-z0-9_-]{1,80}$');
exception when duplicate_object then null; end $$;
alter table public.talk_room_prefs enable row level security;
revoke all on public.talk_room_prefs from public, anon, authenticated;
grant all on public.talk_room_prefs to service_role;
