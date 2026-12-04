"use client";
import { useEffect } from "react";
import { onActivityToken, renewPhoneVault, saveActivityToken, syncAppPush } from "../lib/native-push";

/**
 * 로그인한 화면(/plan)에 하나 — 앱 안에서만 일한다(웹 브라우저에서는 아무것도 하지 않음). 그리는 것은 없다.
 * 앱을 열 때와 앞으로 올 때 기기 등록 · 진행 표시 맞추기(명세 04 2-6) · 휴대폰 금고 갱신(03 3-4).
 */
export default function AppPushSync() {
  useEffect(() => {
    const run = () => { void syncAppPush(); void renewPhoneVault(); };
    run();
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", onVisible);
    const stop = onActivityToken((data) => { void saveActivityToken(data.deviceId, data.displayId, data.token); });
    return () => { document.removeEventListener("visibilitychange", onVisible); stop(); };
  }, []);
  return null;
}
