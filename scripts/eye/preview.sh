#!/usr/bin/env bash
# 손님이 보는 그대로의 미리보기 — 만든 빌드를 운영의 기능 스위치(wrangler.jsonc vars)와 같게 맞춰 띄운다(가짜 AI · 메모리 DB · 비밀값 없음).
#   bash scripts/preview/build.sh && bash scripts/eye/preview.sh [포트=60207]
# 까닭(2026-12-29): 보통 미리보기는 운영에 켜진 화면(직원 추가 · 업무 학습 · 앱 잠금)이 꺼져 있고 운영에 꺼진 화면이 켜져 있어, 손님이 보는 화면을 점검하지 못했다.
# 돈이 오가는 것(결제)과 바깥으로 나가는 것(손님 문자)은 켜지 않는다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
eval "$(node scripts/eye/switches.mjs)"
# 운영은 DB 에 있는 판매자 연락처 — 없으면 약관 · 계정 삭제 화면이 다른 글로 나온다. 실제 연락처 대신 예시 값
export PLATFORM_MAIL_ORDER_STATUS=reported PLATFORM_MAIL_ORDER_NUMBER='2026-예시-0000' PLATFORM_SUPPORT_EMAIL=help@example.com PLATFORM_SUPPORT_PHONE=02-000-0000 PLATFORM_PRIVACY_EMAIL=help@example.com
# 늘 같은 날의 화면 — 날짜가 지났다고 달라진 화면으로 나오지 않게
export EYE_CLOCK="$(node scripts/eye/clock.mjs --start)"
exec bash scripts/preview/start.sh "${1:-60207}"
