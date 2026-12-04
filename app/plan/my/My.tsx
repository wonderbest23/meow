import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { StatusBadge } from "../../../components/status-badge";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { agentConnectionsHref } from "../../../lib/agent/links";
import type { AutonomyLevel } from "../../../lib/prefs/autonomy";
import { PRIVACY_FACTS } from "../../../lib/prefs/privacy";
import { AutonomyPicker } from "./AutonomyPicker";
import { AiConsentRow } from "../../../components/ai-consent/AiConsentRow";
import styles from "./my.module.css";

/*
 * 내 설정 화면 — 묶음마다 제목 한 줄 + 내용. 글은 짧게.
 *   오늘 사용량            % · 막대 · 초기화 시각. 쓴 양을 읽지 못하면 %와 막대 없이 한도만(지어내지 않는다)
 *   어디까지 알아서 할까요   세 단계(AutonomyPicker) + '어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제는 먼저 물어요'
 *   연결                  기존 '앱 · 서비스 연결' 화면으로 가는 한 줄 + 연결 수 · 기존 마이페이지(계정 · 결제)로 가는 한 줄
 *   개인정보 · 보안        금고가 무엇을 어떻게 두는지(lib/prefs/privacy.ts — 구현과 맞는 말만) + AI 국외 이전 동의 철회 줄
 *   본인 정보 지우기       자리만(준비 중) — 지우는 길이 붙으면 이 묶음에 단추를 단다
 * 규칙 시험: scripts/prefs-autonomy.test.ts
 */
export const MY_TITLE = "내 설정";

export default function My({ usage, level, connected }: { usage: { percent: number | null; headline: string; detail: string }; level: AutonomyLevel; connected: number | null }) {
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
        <Link className={styles.row} href={agentConnectionsHref()} data-my-connections="">
          <span className={styles.rowText}><b>앱 · 서비스 연결</b><span>{connected === null ? "연결한 서비스를 보고 끊을 수 있어요" : connected > 0 ? `${connected}개 연결됨` : "아직 연결한 서비스가 없어요"}</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
        <Link className={styles.row} href="/plan/me">
          <span className={styles.rowText}><b>계정 · 결제 내역</b><span>이메일 · 내 사업 · 결제 내역</span></span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </section>

    <section className={styles.block} aria-labelledby="my-privacy" data-my-section="privacy">
      <h2 id="my-privacy">개인정보 · 보안</h2>
      <dl className={styles.facts}>
        {PRIVACY_FACTS.map((fact) => <div key={fact.id} data-my-fact={fact.id}><dt>{fact.title}</dt><dd>{fact.line}</dd></div>)}
      </dl>
      {/* AI 국외 이전 동의 — 상태 · 철회(components/ai-consent/AiConsentRow.tsx). PR #570 의 메뉴 표(lib/prefs/settings-menu.ts)가 들어오면 '개인정보 · 보안' 묶음의 줄로 옮긴다 */}
      <AiConsentRow />
    </section>

    <section className={styles.block} aria-labelledby="my-erase" data-my-section="erase" data-my-erase="">
      <h2 id="my-erase">본인 정보 지우기</h2>
      <div className={`${styles.row} ${styles.rowStatic}`}>
        <span className={styles.rowText}><b>맡긴 정보 한 번에 지우기</b><span>지금은 앱 · 서비스 연결에서 하나씩 끊을 수 있어요.</span></span>
        <StatusBadge tone="neutral">준비 중</StatusBadge>
      </div>
    </section>
  </TalkSideScreen>;
}
