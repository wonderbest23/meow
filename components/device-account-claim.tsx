"use client";

import { useLayoutEffect } from "react";
import { claimDeviceAccount } from "../lib/plan-builder/device-data";

/*
 * 이 기기 자료를 읽는 화면(사람 · 사람 프로필 · 공개 범위 · 일 지도 · 둘러보기 사업 구경 · 사업 상세)이 맨 앞에 둔다.
 * 화면들은 이 기기 자료를 useEffect 에서 읽는다 — useLayoutEffect 는 같은 그림의 모든 useEffect 보다 먼저 돈다.
 * 그래서 로그아웃 없이 다른 계정으로 들어와도(세션만 바뀜) 앞 계정의 직원 · 당부 · 모의 참여가 한 번도 그려지지 않는다(2026-12-07 사이트 점검 B-43).
 * account = 서버가 그린 계정 구분값(lib/plan-builder/account-linking.ts planOwnerKey — 자격 증명이 아니다). 규칙 시험: scripts/device-data-owner.test.ts
 */
export function DeviceAccountClaim({ account }: { account: string }) {
  useLayoutEffect(() => { claimDeviceAccount(account); }, [account]);
  return null;
}
