"use client";

import "./homepage-kit.css";
import { apiMessage, userErrorMessage } from "../lib/client/user-error";
import { useEffect, useRef, useState } from "react";
import { ConsentList } from "./consent-list";
import { FieldLabel, TextField } from "./app-field";

type Settings = { phone: string | null; phoneReady: boolean; weeklyEnabled: boolean | null; published: boolean; smsReady: boolean; emailReady: boolean };

const pretty = (phone: string) => phone.replace(/^(\d{3})(\d{4})(\d{4})$/, "$1-$2-$3");

/*
 * 사장님 알림 — 새 문의와 주간 리포트를 문자로(알리고). 번호는 공개 홈페이지에 나가지 않는다.
 * 가게 전화가 010 이면 그 번호를 먼저 채워 둔다(저장은 동의하고 눌러야 된다).
 */
export function HomepageAlertSettings({ projectId, suggestedPhone }: { projectId: string | null; suggestedPhone?: string }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [phone, setPhone] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  /*
   * 가게 전화(제안 번호)는 처음 채울 때만 쓴다 — 예전엔 사업자 정보 칸에 전화번호를 한 글자 칠 때마다
   * 설정을 다시 불러와, 여기 적던 알림 번호가 지워졌다.
   */
  const suggestedRef = useRef(suggestedPhone);
  const touched = useRef(false);
  useEffect(() => { suggestedRef.current = suggestedPhone; }, [suggestedPhone]);
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    setLoadError(false);
    void fetch(`/api/projects/${projectId}/landing/alerts`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        // 404(홈페이지 없음)·401(로그인 전)은 칸을 숨기고, 그 밖의 실패는 '불러오지 못했어요'
        if (response.status === 404 || response.status === 401) return;
        if (!response.ok) throw new Error("ALERT_SETTINGS_UNAVAILABLE");
        const data = await response.json() as Settings;
        setSettings(data);
        if (touched.current) return;
        const suggested = (suggestedRef.current ?? "").replace(/[\s-]/g, "");
        setPhone(data.phone ? pretty(data.phone) : /^010\d{8}$/.test(suggested) ? pretty(suggested) : "");
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [projectId, reload]);
  if (projectId && loadError && !settings) return <div className="hk-alerts"><p className="hk-empty" role="alert">문자 알림 설정을 불러오지 못했어요. <button type="button" className="hk-url-btn" onClick={() => setReload((n) => n + 1)}>다시 불러오기</button></p></div>;
  if (!projectId || !settings || !settings.phoneReady) return null;

  const save = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/projects/${projectId}/landing/alerts`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as Settings & { error?: { message?: string } };
      if (!response.ok) throw new Error(data.error?.message ?? "저장하지 못했어요.");
      setSettings(data); setPhone(data.phone ? pretty(data.phone) : ""); setAgreed(false); setMessage(done);
    } catch (e) { setMessage(userErrorMessage(e, "저장하지 못했어요.")); }
    finally { setBusy(false); }
  };
  const typed = phone.replace(/[\s-]/g, "");
  const changed = typed !== (settings.phone ?? "");
  return (
    <div className="hk-alerts">
      <form onSubmit={(event) => { event.preventDefault(); void save({ phone: typed, agreed }, typed ? "문자 받을 휴대폰을 저장했어요." : "문자 알림을 껐어요."); }}>
        <FieldLabel className="hk-alerts-phone"><span>문의 알림 문자 받을 휴대폰</span>
          <TextField value={phone} onChange={(event) => { touched.current = true; setPhone(event.target.value); setMessage(""); }} inputMode="tel" placeholder="010-1234-5678" autoComplete="tel" />
        </FieldLabel>
        {/* 동의 — 공용 동의 목록(동그란 체크·(필수)), 대표 요청 2026-10-16 */}
        {changed && typed ? <ConsentList className="hk-alerts-consent" items={[{ key: "sms", label: "문의 알림 문자 수신 동의", note: <>새 문의(문의자 이름·연락처 포함), 주간 리포트, 세금 신고 마감·도메인 연결 안내를 문자로 받아요. 번호는 알림에만 쓰고 홈페이지에 공개하지 않아요.</> }]} values={{ sms: agreed }} onChange={(next) => setAgreed(Boolean(next.sms))} /> : null}
        <button type="submit" disabled={busy || !changed || (Boolean(typed) && !agreed)}>{typed ? "저장" : "문자 끄기"}</button>
      </form>
      {settings.smsReady ? null : <small>문자 발송을 준비하고 있어요. 문의는 ‘손님 문의’에 그대로 쌓여요.</small>}
      {settings.weeklyEnabled !== null ? (
        <label className="hk-alerts-weekly">
          <input type="checkbox" checked={settings.weeklyEnabled} disabled={busy} onChange={(event) => void save({ weeklyEnabled: event.target.checked }, event.target.checked ? "주간 리포트를 켰어요." : "주간 리포트를 껐어요.")} />
          <span><strong>주간 리포트 받기</strong><small>{settings.smsReady && settings.phone ? "월요일 아침 문자로 · 세금 신고 마감도 알려요" : settings.emailReady ? "월요일 아침 가입한 이메일로" : settings.smsReady ? "위에 휴대폰 번호를 저장하면 가요" : "알림 보내기를 준비하고 있어요"}{settings.published ? "" : " · 공개한 뒤부터"}</small></span>
        </label>
      ) : null}
      {message ? <p className="hk-alerts-msg" role="status">{message}</p> : null}
    </div>
  );
}
