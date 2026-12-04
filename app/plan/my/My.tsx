import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { agentConnectionsHref } from "../../../lib/agent/links";
import type { AutonomyLevel } from "../../../lib/prefs/autonomy";
import { PRIVACY_FACTS } from "../../../lib/prefs/privacy";
import { ERASE_ROW, isControl, isSoon, MY_MENU_SECTIONS, PRIVACY_ROWS, type MenuRow, type WorkAlertSwitch } from "../../../lib/prefs/settings-menu";
import { AiConsentRow } from "../../../components/ai-consent/AiConsentRow";
import { AutonomyPicker } from "./AutonomyPicker";
import { SoonRow } from "./SoonRow";
import { WorkAlerts } from "./WorkAlerts";
import styles from "./my.module.css";

/*
 * 내 설정 화면 — 묶음마다 제목 한 줄 + 내용. 글은 짧게. 묶음 순서와 '알림 · 계정 · 도움' 줄은 lib/prefs/settings-menu.ts 의 표.
 *   오늘 사용량            % · 막대 · 초기화 시각. 쓴 양을 읽지 못하면 %와 막대 없이 한도만(지어내지 않는다)
 *   어디까지 알아서 할까요   세 단계(AutonomyPicker) + '어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제는 먼저 물어요'
 *   연결                  연결한 서비스 이름마다 한 줄 + 기존 '앱 · 서비스 연결' 화면으로 가는 한 줄(연결 추가 · 끊기는 그 화면에서)
 *   알림                  대신 하는 일 알림 스위치 셋(WorkAlerts — 바로 저장) + 표의 줄
 *   알림 · 계정 · 도움      표의 줄 — 지금 있는 화면으로 가는 줄 또는 '준비 중' 줄(SoonRow)
 *   개인정보 · 보안        금고가 무엇을 어떻게 두는지(lib/prefs/privacy.ts — 구현과 맞는 말만) + 표의 PRIVACY_ROWS(AI 국외 이전 동의 철회)
 *   본인 정보 지우기       준비 중 줄 — 지우는 길이 붙으면 표의 ERASE_ROW 를 주소 줄로 바꾼다
 * 규칙 시험: scripts/prefs-autonomy.test.ts · scripts/settings-menu.test.ts
 */
export const MY_TITLE = "내 설정";

export type MyConnection = { id: string; name: string };

function MenuRows({ rows }: { rows: ReadonlyArray<MenuRow> }) {
  return <div className={styles.rows}>
    {rows.map((row) => isControl(row) ? <div key={row.id} data-my-control={row.id}>{row.control === "ai-consent" && <AiConsentRow />}</div>
      : isSoon(row) ? <SoonRow key={row.id} id={row.id} label={row.label} line={row.line} now={row.now} />
      : <Link key={row.id} className={styles.row} href={row.href} data-my-row={row.id}>
        <span className={styles.rowText}><b>{row.label}</b><span>{row.line}</span></span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>)}
  </div>;
}

export default function My({ usage, level, connections, workAlerts }: { usage: { percent: number | null; headline: string; detail: string }; level: AutonomyLevel; connections: ReadonlyArray<MyConnection> | null; workAlerts: Record<WorkAlertSwitch, boolean> | null }) {
  const connected = connections?.length ?? null;
  return <TalkSideScreen title={MY_TITLE} current="my">
    <section className={styles.block} aria-labelledby="my-usage" data-my-section="usage">
      <h2 id="my-usage">오늘 사용량</h2>
      <div className={styles.panel}>
        <p className={styles.big}>{usage.headline}</p>
        {usage.percent !== null && <div className={styles.meter} role="progressbar" aria-label="오늘 사용량" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent}><i style={{ width: `${usage.percent}%` }} /></div>}
        <p className={styles.small}>{usage.detail}</p>
      </div>
    </section>

    <section className={styles.block} aria-labelledby="my-autonomy" data-my-section="autonomy">
      <h2 id="my-autonomy">어디까지 알아서 할까요</h2>
      <AutonomyPicker initial={level} />
    </section>

    <section className={styles.block} aria-labelledby="my-links" data-my-section="links">
      <h2 id="my-links">연결</h2>
      <div className={styles.rows}>
        {connections?.map((item) => <Link key={item.id} className={styles.row} href={agentConnectionsHref()} data-my-row={`connection-${item.id}`} data-my-connection={item.id}>
          <span className={styles.rowText}><b>{item.name}</b><span>연결됨</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>)}
        <Link className={styles.row} href={agentConnectionsHref()} data-my-row="connections" data-my-connections="">
          <span className={styles.rowText}><b>{connected ? "연결 추가 · 끊기" : "앱 · 서비스 연결"}</b><span>{connected === null ? "연결한 서비스를 보고 끊을 수 있어요" : connected > 0 ? `${connected}개 연결됨` : "아직 연결한 서비스가 없어요"}</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </section>

    {MY_MENU_SECTIONS.map((section) => <section key={section.id} className={styles.block} aria-labelledby={`my-${section.id}`} data-my-section={section.id}>
      <h2 id={`my-${section.id}`}>{section.title}</h2>
      {section.id === "alerts" && <WorkAlerts initial={workAlerts} />}
      <MenuRows rows={section.rows} />
    </section>)}

    <section className={styles.block} aria-labelledby="my-privacy" data-my-section="privacy">
      <h2 id="my-privacy">개인정보 · 보안</h2>
      <dl className={styles.facts}>
        {PRIVACY_FACTS.map((fact) => <div key={fact.id} data-my-fact={fact.id}><dt>{fact.title}</dt><dd>{fact.line}</dd></div>)}
      </dl>
      <MenuRows rows={PRIVACY_ROWS} />
    </section>

    <section className={styles.block} aria-labelledby="my-erase" data-my-section="erase" data-my-erase="">
      <h2 id="my-erase">본인 정보 지우기</h2>
      <MenuRows rows={[ERASE_ROW]} />
    </section>
  </TalkSideScreen>;
}
