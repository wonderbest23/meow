-- 앱 구독(자동 갱신) 이용 권한 — 아이폰 · 안드로이드 스토어 구독 한 건이 한 줄(2026-12-05, 운영 적용은 사장님 OK 뒤 · 그때까지 IAP_SUB_ENABLED 꺼짐).
-- 대입: 기존 한 번 사는 인앱결제(payment_orders · lib/payments/apple-iap.ts · google-play-iap.ts)의 확인 결과를 그대로 적되, 구독은 '언제까지'가 바뀌므로 따로 둔다.
--   아이폰: 원래 거래 번호(originalTransactionId) — 갱신해도 같다. App Store 서버 알림(DID_RENEW · EXPIRED · …)이 이 줄을 고친다.
--   안드로이드: 구매 토큰의 sha256(토큰 자체는 적지 않는다) — 갱신해도 같다.
-- 번호: 앱 칸(20261206140100~140300) 뒤에 서도록 main 마지막 번호 뒤로 매김(조정자 지시 2026-12-05). 같은 표 이름 없음(origin · 열린 PR 확인).
-- 서비스 열쇠로만 접근. 탈퇴하면 지운다(lib/payments/subscription-store.ts removeSubscriptionRows + on delete cascade). 반복 실행 안전.
create table if not exists public.app_subscriptions (
  platform        text not null,
  original_id     text not null,
  user_id         uuid not null references auth.users(id) on delete cascade,
  product_id      text not null,
  store_product   text not null,
  status          text not null default 'active',
  expires_at      timestamptz,
  auto_renew      boolean not null default true,
  environment     text not null default 'Production',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (platform, original_id)
);
do $$ begin
  alter table public.app_subscriptions add constraint app_subscriptions_platform check (platform in ('ios', 'android'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.app_subscriptions add constraint app_subscriptions_status check (status in ('active', 'grace', 'retry', 'expired', 'revoked', 'pending'));
exception when duplicate_object then null; end $$;
create index if not exists app_subscriptions_user_idx on public.app_subscriptions (user_id);

alter table public.app_subscriptions enable row level security;
revoke all on public.app_subscriptions from public, anon, authenticated;
grant all on public.app_subscriptions to service_role;
