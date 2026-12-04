-- 앱 푸시 광고 받기 동의(운영 적용은 사장님 OK 뒤 · 그때까지 PUSH_ENABLED 꺼짐).
-- 근거: 참고 앱 광고 알림(category=ad_notice)은 동의한 손님에게만 · [광고성 정보 수신거부] 단추(명세 04 1-2 · 규칙 18) — 앱 심사 4.5.4 · 정보통신망법 광고 표시.
-- 번호: push_devices(20261206140000) · 앱 칸(20261206140100) 뒤에 서야 해서 main 마지막 번호 뒤로 매김(조정자 지시 2026-12-05).
-- 동의는 계정 단위로 받고 그 계정의 앱 기기 줄 전부에 적는다(lib/push/app-devices.ts setPromo). 기본은 받지 않음.
do $$ begin
  if to_regclass('public.push_devices') is null then
    raise exception 'push_devices 표가 없어요 — 웹 푸시 마이그레이션(push_devices)을 먼저 적용하세요';
  end if;
end $$;

alter table public.push_devices add column if not exists promo_ok boolean not null default false;
create index if not exists push_devices_promo_idx on public.push_devices (promo_ok) where promo_ok and disabled_at is null;
