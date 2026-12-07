"use client";

import { useCallback, useEffect, useState } from "react";
import { leavePhoneFrame } from "../../../../lib/client/phone-frame";
import { clearWorkMap, readWorkMap, saveWorkMap } from "../../../../lib/staff-map/device-store";
import { STAFF_MAP_PREVIEW_FIXTURES, type PreviewFixture } from "../../../../lib/staff-map/config";
import { cadenceLabel, dayLabel, evidenceLine, GAP_TEXT, LEVEL_LABEL, peopleLine, SIGNAL_LABEL, WORK_MAP_TEXT, workMapError } from "../../../../lib/staff-map/text";
import type { WorkMap } from "../../../../lib/staff-map/types";
import { SubScreen } from "../../my/SubScreen";
import explore from "../../explore/explore.module.css";
import styles from "./work-map.module.css";

/*
 * 일 지도 화면 — 하위 화면 틀(← 원 + 가운데 제목 · 회색 바탕) 위에 흰 카드 층. 틀 안 화면이라 틀 부품만(scripts/frame-vocabulary.test.ts).
 *   연결 층   무엇을 읽고 무엇을 남기는지 네 줄 + [구글 연결](맨 위 창에서 구글 허락 화면으로) — 미리보기에서는 시험 자료 칩(사무실 · 알림 9할 메일함)
 *   훑는 중   한 줄(상태)
 *   지도      요약 · 되풀이 일 카드(이름 · 주기 · 다음 날 · 근거 종류와 개수 · 관련된 사람 수 · 서식 · 대신 할 수 있는 정도) · 더 채우려면(빈 곳) · 알림 신호
 *             되풀이 일이 없으면 '지도가 비었다'가 아니라 '어디를 더 연결하면 채워지는지'를 먼저 보인다
 * 지도는 이 기기에만 둔다(lib/staff-map/device-store.ts — 저장 · 읽기 모두 마지막 문을 넘은 것만). 서버는 지도를 저장하지 않는다.
 */
type Phase = { kind: "idle" } | { kind: "scanning" } | { kind: "error"; code: string | null } | { kind: "cleared" } | { kind: "asking" };
const FIXTURE_LABEL: Record<string, string> = { office: WORK_MAP_TEXT.previewOffice, alerts: WORK_MAP_TEXT.previewAlerts };

export default function WorkMapScreen({ google, preview }: { google: boolean; preview: boolean }) {
  const [map, setMap] = useState<WorkMap | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [connect, setConnect] = useState(false);

  const scan = useCallback(async (fixture?: PreviewFixture) => {
    setPhase({ kind: "scanning" });
    try {
      const res = await fetch("/api/people/work-map/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(fixture ? { fixture } : {}), credentials: "same-origin" });
      const body = await res.json().catch(() => null) as { map?: unknown; error?: { code?: string } } | null;
      const saved = res.ok && body?.map ? saveWorkMap(window.localStorage, body.map) : null;
      if (saved) { setMap(saved); setConnect(false); setPhase({ kind: "idle" }); return; }
      setPhase({ kind: "error", code: body?.error?.code ?? null });
    } catch { setPhase({ kind: "error", code: null }); }
  }, []);

  useEffect(() => {
    setMap(readWorkMap(window.localStorage));
    const params = new URLSearchParams(window.location.search);
    const granted = params.get("granted") === "1", error = params.get("error");
    if (granted || error) window.history.replaceState(null, "", window.location.pathname);
    if (error) setPhase({ kind: "error", code: error });
    else if (granted) void scan();
  }, [scan]);

  const showConnect = !map || connect;
  const busy = phase.kind === "scanning";
  return <SubScreen id="work-map" title={WORK_MAP_TEXT.title} tone="gray" back={{ href: "/plan/people", label: WORK_MAP_TEXT.back }}>
    <div className={styles.screen} data-work-map="" aria-busy={busy}>
      <p className={styles.status} role="status" data-work-map-status={phase.kind}>
        {phase.kind === "scanning" ? WORK_MAP_TEXT.scanning : phase.kind === "error" ? workMapError(phase.code) : phase.kind === "cleared" ? WORK_MAP_TEXT.cleared : ""}
      </p>
      {showConnect && <section className={styles.layer} data-work-map-connect="">
        <h2>{WORK_MAP_TEXT.connectTitle}</h2>
        <dl className={styles.rows}>
          {WORK_MAP_TEXT.connectRows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
        </dl>
        <p className={styles.small}>{WORK_MAP_TEXT.connectNote}</p>
        {google
          ? <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={busy} onClick={() => leavePhoneFrame("/api/people/work-map/google")} data-work-map-google="">{WORK_MAP_TEXT.google}</button>
          : <button type="button" className={`${explore.sheetSoon} ${styles.press}`} disabled data-work-map-google="soon">{WORK_MAP_TEXT.googleSoon}</button>}
        {preview && <div className={styles.fixtures}>
          <p className={styles.small}>{WORK_MAP_TEXT.previewLabel}</p>
          <div className={styles.chips}>
            {STAFF_MAP_PREVIEW_FIXTURES.map((name) => <button key={name} type="button" className={explore.chip} disabled={busy} onClick={() => void scan(name)} data-work-map-fixture={name}>{FIXTURE_LABEL[name] ?? name}</button>)}
          </div>
        </div>}
      </section>}
      {map && <MapView map={map} />}
      {map && <div className={styles.chips} data-work-map-actions="">
        <button type="button" className={explore.chip} disabled={busy} onClick={() => setConnect(true)} data-work-map-rescan="">{WORK_MAP_TEXT.rescan}</button>
        {/* 지우는 단추는 한 번 묻는다(2026-12-07 사이트 점검 B-39 의 일반 규칙 — 규칙 시험 scripts/site-check-tabs.test.ts) */}
        <button type="button" className={explore.chip} disabled={busy} onClick={() => setPhase({ kind: "asking" })} data-work-map-clear="">{WORK_MAP_TEXT.clear}</button>
      </div>}
      {map && phase.kind === "asking" && <div className={styles.chips} role="group" aria-label={WORK_MAP_TEXT.clearAsk} data-work-map-clear-ask="">
        <p className={styles.small}>{WORK_MAP_TEXT.clearAsk}</p>
        <button type="button" className={explore.chip} onClick={() => { clearWorkMap(window.localStorage); setMap(null); setConnect(false); setPhase({ kind: "cleared" }); }} data-work-map-clear-yes="">{WORK_MAP_TEXT.clearYes}</button>
        <button type="button" className={explore.chip} onClick={() => setPhase({ kind: "idle" })} data-work-map-clear-no="">{WORK_MAP_TEXT.clearNo}</button>
      </div>}
    </div>
  </SubScreen>;
}

function MapView({ map }: { map: WorkMap }) {
  const c = map.coverage;
  const summary = <section className={styles.layer} data-work-map-summary="">
    <p className={styles.figure}><b>{map.items.length}</b><span>{WORK_MAP_TEXT.summary(map.windowDays)}</span></p>
    <p className={styles.small}>{WORK_MAP_TEXT.coverage(c.files, c.mailSent, c.mailHuman, c.mailAuto)}</p>
    <p className={styles.faint}>{map.ai.calls ? WORK_MAP_TEXT.aiNote(map.ai.calls, map.ai.cap) : WORK_MAP_TEXT.aiOff}{c.truncated ? ` · ${WORK_MAP_TEXT.truncated}` : ""}</p>
  </section>;
  const gaps = map.gaps.length > 0 && <section className={styles.layer} data-work-map-gaps="">
    <h2>{WORK_MAP_TEXT.gaps}</h2>
    <ul className={styles.list}>
      {map.gaps.map((gap, index) => { const text = GAP_TEXT[gap.kind](gap); return <li key={`${gap.kind}-${index}`} data-work-map-gap={gap.kind}><b>{text.title}</b><span>{text.line}</span></li>; })}
    </ul>
  </section>;
  const signals = map.signals.length > 0 && <section className={styles.layer} data-work-map-signals="">
    <h2>{WORK_MAP_TEXT.signals}</h2>
    <p className={styles.small}>{WORK_MAP_TEXT.signalsLine}</p>
    <ul className={styles.list}>
      {map.signals.map((signal, index) => <li key={`${signal.kind}-${signal.service}-${index}`} data-work-map-signal={signal.kind}>
        <b>{SIGNAL_LABEL[signal.kind]} · {signal.service}</b>
        <span>{cadenceLabel(signal.cadence)} · {signal.count}번{signal.nextOn ? ` · ${WORK_MAP_TEXT.next} ${dayLabel(signal.nextOn)}` : ""}</span>
      </li>)}
    </ul>
  </section>;
  if (!map.items.length) return <>
    <section className={styles.layer} data-work-map-empty="">
      <h2>{WORK_MAP_TEXT.emptyTitle}</h2>
      <p className={styles.small}>{WORK_MAP_TEXT.emptyLine}</p>
      <p className={styles.faint}>{WORK_MAP_TEXT.coverage(c.files, c.mailSent, c.mailHuman, c.mailAuto)}</p>
    </section>
    {gaps}{signals}
  </>;
  return <>
    {summary}
    {map.items.map((item) => <article key={item.id} className={styles.layer} data-work-map-item={item.id}>
      <div className={styles.itemHead}>
        <h2 data-work-map-item-name="">{item.name}</h2>
        <span className={styles.tag} data-work-map-level={item.delegate.level}>{LEVEL_LABEL[item.delegate.level]}</span>
      </div>
      <p className={styles.text}>{cadenceLabel(item.cadence)}{item.nextOn ? ` · ${WORK_MAP_TEXT.next} ${dayLabel(item.nextOn)}` : ` · ${WORK_MAP_TEXT.last} ${dayLabel(item.lastOn)}`}</p>
      <dl className={styles.rows}>
        <div><dt>근거</dt><dd>{evidenceLine(item)}</dd></div>
        {item.people.length > 0 && <div><dt>{WORK_MAP_TEXT.people}</dt><dd>{peopleLine(item)}{item.counterpart !== "없음" ? ` · ${item.counterpart}` : ""}</dd></div>}
        {item.template && <div><dt>{WORK_MAP_TEXT.template}</dt><dd>{item.template}</dd></div>}
      </dl>
      <p className={styles.small}>{item.delegate.why}</p>
    </article>)}
    {gaps}{signals}
  </>;
}
