"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { appendDays, dayLabel, groupLine, type VaultActivityGroup, type VaultActivityView } from "../../../lib/agent/vault-activity-view";
import styles from "./settings-detail.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 금고 사용 기록(R16 — 명세 03 188 · 267줄): 최근 7일 요약(읽음 · 보냄 · 지움/바꿈 횟수 + 서비스 줄) → 오늘 · 어제 · 날짜별 묶음(한 줄 '네이버 읽기 6회' + 맥락 메모 + 시각)
 * → 줄을 누르면 원본 시트(실제 요청 주소와 초 단위 시각). 50 사건씩 다음 쪽([더 보기]).
 * 모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 흰 바탕 · 테두리 요약 카드(파란 기운 숫자 칸 셋) · 날짜 묶음 이름 + 선으로 나눈 줄 · 테두리 알약 [더 보기]. 원본 시트는 그대로.
 * 자료는 GET /api/agent/access-log(#614). 예전 모양 대입: 요약 카드 = 명세 23 C-11 사용량 카드 틀(radiusUsageCard 20 · surfaceCard), 줄 = phone_region_row 52,
 *   날짜 이름 = typeDateLabel 14 medium, 시트 = sheet-present + card_header_bar(명세 23 A-7 · B).
 */
export function VaultActivity() {
  const [view, setView] = useState<VaultActivityView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "failed">("loading");
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<VaultActivityGroup | null>(null);
  const close = useCallback(() => setOpen(null), []);

  const load = useCallback(async (before: number | null) => {
    const res = await fetch(`/api/agent/access-log${before ? `?before=${before}` : ""}`, { cache: "no-store" }).catch(() => null);
    if (!res) return "failed" as const;
    if (res.status === 404) return "none" as const;
    if (!res.ok) return "failed" as const;
    return (await res.json().catch(() => null)) as VaultActivityView | null ?? "failed" as const;
  }, []);
  useEffect(() => { void load(null).then((result) => { if (typeof result === "string") setState(result); else { setView(result); setState("ready"); } }); }, [load]);
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(Boolean(open), close);
  useEffect(() => { if (!open) return; const key = (event: KeyboardEvent) => { if (event.key === "Escape") close(); }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [open, close]);

  const next = async () => {
    if (!view?.next || more) return;
    setMore(true);
    const result = await load(view.next);
    setMore(false);
    if (typeof result !== "string") setView({ ...result, summary: view.summary, days: appendDays(view.days, result.days) });
  };

  if (state === "loading") return <p className={styles.empty} role="status">기록을 불러오는 중…</p>;
  if (state === "none") return <p className={styles.empty} role="status" data-vault-activity="none">아직 기록이 없어요.</p>;
  if (state === "failed" || !view) return <p className={styles.empty} role="alert">지금은 기록을 읽지 못했어요. 잠시 후 다시 열어 주세요.</p>;
  const { summary } = view;
  return <div className={styles.protPage} data-vault-activity="">
    <section className={styles.protCard} aria-labelledby="vault-week">
      <h2 id="vault-week" className={styles.protCardTitle}>최근 7일</h2>
      <dl className={styles.protCounts}>
        <div><dt>읽음</dt><dd>{summary.reads}</dd></div>
        <div><dt>보냄</dt><dd>{summary.sends}</dd></div>
        <div><dt>지움 · 바꿈</dt><dd>{summary.changes}</dd></div>
      </dl>
      <p className={styles.protSub}>{summary.providersText || "이번 주에 쓴 서비스가 없어요"}</p>
    </section>
    {view.days.length === 0 ? <p className={styles.empty}>아직 기록이 없어요.</p> : view.days.map((day) => <section key={day.day} aria-label={dayLabel(day.day, day.offset)}>
      <h2 className={styles.protGroup}>{dayLabel(day.day, day.offset)}</h2>
      <div className={styles.protList}>
        {day.groups.map((group) => <button key={`${group.at}-${group.provider}-${group.action}`} type="button" className={styles.protItem} onClick={() => setOpen(group)} data-vault-row={group.kind}>
          <span className={styles.protText}><b className={styles.protName}>{groupLine(group)}</b>{group.context || group.field ? <span className={styles.protSub}>{[group.context, group.field].filter(Boolean).join(" · ")}</span> : null}</span>
          <span className={styles.protTime}>{group.time}</span>
        </button>)}
      </div>
    </section>)}
    {view.hasMore ? <button type="button" className={styles.protMore} onClick={() => void next()} disabled={more}>{more ? "불러오는 중…" : "더 보기"}</button> : null}
    <p className={styles.protNote}>{view.note}</p>
    {open ? <>
      <div className={styles.scrim} onClick={close} aria-hidden="true" />
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={groupLine(open)} data-vault-raw="">
        <div className={styles.sheetHead}><h2>{groupLine(open)}</h2><button type="button" className={styles.close} onClick={close} aria-label="닫기"><X size={24} aria-hidden="true" /></button></div>
        <p className={styles.sheetMono}>{dayLabel(open.day, open.dayOffset)} {open.time}{open.context ? ` · ${open.context}` : ""}</p>
        {open.requests.length ? open.requests.map((request, index) => <div key={`${request.at}-${index}`} className={styles.raw}>
          <code>{request.method ? `${request.method} ` : ""}{request.targetShort}</code><span>{request.time}</span>
        </div>) : <div className={styles.raw}><span>값은 남기지 않고 한 일만 적었어요.</span></div>}
      </div>
    </> : null}
  </div>;
}
