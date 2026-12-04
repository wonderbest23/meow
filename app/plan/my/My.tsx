import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { agentConnectionsHref } from "../../../lib/agent/links";
import { MY_LABEL } from "../../../lib/talk/entry";
import { ACCOUNT_CARD, isControl, isSoon, MY_MENU_GROUPS, type MenuRow } from "../../../lib/prefs/settings-menu";
import { AiConsentRow } from "../../../components/ai-consent/AiConsentRow";
import { MenuIcon } from "./MenuIcon";
import { SoonRow } from "./SoonRow";
import styles from "./my.module.css";
import type { CreditCardView } from "../../../lib/credits/view";

/*
 * 내 설정 화면 — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-7 · 원본 캡처). 순서 · 묶음 · 줄은 lib/prefs/settings-menu.ts 의 표.
 *   회색 바탕 #F7F7F7 + 흰 카드 r20 · 카드 사이 12 · 큰 제목 22
 *   사용량 카드   제목 17 #111 + 오른쪽 'n% 사용' 13 #999 / 안내 13 #B7B7B7 / 막대 8(검정 / #EEE). 쓴 양을 읽지 못하면 %와 막대 없이 한도만(지어내지 않는다)
 *                 참고 앱의 아래 줄(초기화 표 링크)은 우리에게 그 기능이 없어 만들지 않는다
 *   연결 카드     제목 + 개수(#7F7F7F) / 연결한 서비스 이름 + › → 기존 '앱 · 서비스 연결' 화면(연결 추가 · 끊기는 그 화면에서)
 *   묶음          라벨 14 #949494(카드 안쪽 글과 같은 자리) + (안내 카드) + 줄 카드: 줄 53 = 아이콘 + 이름 17 #000 + › #B2B2B2, 줄 사이 구분선은 글 시작점부터
 *   계정 카드     얼굴 아이콘 + 이메일(없으면 '내 계정') + 회색 한 줄 + ›
 * 규칙 시험: scripts/settings-menu.test.ts · scripts/prefs-autonomy.test.ts · scripts/ui-rules.mjs('내 설정' — 실측 치수를 getComputedStyle 로)
 */
/** 화면 제목 = 아래 탭 줄 다섯째 칸 · 서랍 줄 이름(lib/talk/entry.ts 한 곳) */
export const MY_TITLE = MY_LABEL;

export type MyConnection = { id: string; name: string };

const Chevron = () => <ChevronRight className={styles.chev} size={20} aria-hidden="true" data-my-chev="" />;

function MenuRows({ rows }: { rows: ReadonlyArray<MenuRow> }) {
  return <div className={`${styles.card} ${styles.rows}`} data-my-group-rows="">
    {rows.map((row) => isControl(row) ? <div key={row.id} className={styles.controlRow} data-my-control={row.id}><MenuIcon name={row.icon} className={styles.rowIcon} />{row.control === "ai-consent" && <AiConsentRow />}</div>
      : isSoon(row) ? <SoonRow key={row.id} id={row.id} label={row.label} icon={row.icon} now={row.now} />
      : <Link key={row.id} className={styles.row} href={row.href} data-my-row={row.id}>
        <MenuIcon name={row.icon} className={styles.rowIcon} />
        <span className={styles.rowLabel} data-my-row-label="">{row.label}</span>
        <Chevron />
      </Link>)}
  </div>;
}

export default function My({ usage, credits, connections, email }: { usage: { percent: number | null; headline: string; detail: string }; /** 대화 크레딧이 켜졌을 때(lib/credits/view.ts) — 카드가 크레딧 % + 아래 쿠폰 줄로 바뀐다 */ credits?: CreditCardView | null; connections: ReadonlyArray<MyConnection> | null; email: string | null }) {
  const connected = connections?.length ?? null;
  return <TalkSideScreen title={MY_TITLE} current="my">
    <div className={styles.screen} data-my-screen="">
      <h1 className={styles.bigTitle}>{MY_TITLE}</h1>

      {credits ? <section className={`${styles.card} ${styles.usage}`} aria-labelledby="my-usage" data-my-section="usage" data-my-credits="">
        <div className={styles.usageHead}>
          <h2 id="my-usage">사용량</h2>
          <span className={styles.usagePct} data-my-usage-pct="">{credits.percent}% 사용</span>
        </div>
        <p className={styles.usageNote} data-my-usage-note="">{credits.note}</p>
        <div className={styles.meter} role="progressbar" aria-label="사용량" aria-valuemin={0} aria-valuemax={100} aria-valuenow={credits.percent} data-my-meter=""><i style={{ width: `${credits.percent}%` }} /></div>
        <Link className={styles.usageRow} href={credits.row.href} data-my-usage-row="">
          <span className={styles.usageLink}>{credits.row.label}</span>
          <span className={styles.usageCount}>{credits.row.count}</span>
          <Chevron />
        </Link>
      </section> : <section className={`${styles.card} ${styles.usage}`} aria-labelledby="my-usage" data-my-section="usage">
        <div className={styles.usageHead}>
          <h2 id="my-usage">오늘 사용량</h2>
          {usage.percent !== null && <span className={styles.usagePct} data-my-usage-pct="">{usage.percent}% 사용</span>}
        </div>
        <p className={styles.usageNote} data-my-usage-note="">{usage.percent === null ? `${usage.headline}. ${usage.detail}` : usage.detail}</p>
        {usage.percent !== null && <div className={styles.meter} role="progressbar" aria-label="오늘 사용량" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} data-my-meter=""><i style={{ width: `${usage.percent}%` }} /></div>}
      </section>}

      <Link className={`${styles.card} ${styles.conn}`} href={agentConnectionsHref()} data-my-section="links" data-my-connections="">
        <span className={styles.connHead}><b>앱 · 서비스 연결</b>{connected !== null && <span className={styles.connCount}>{connected}개</span>}</span>
        <span className={styles.connNames}>{connections?.length
          ? connections.map((item, index) => <span key={item.id} data-my-connection={item.id}>{index ? " · " : ""}{item.name}</span>)
          : connected === 0 ? "아직 연결한 서비스가 없어요" : "연결한 서비스를 보고 끊을 수 있어요"}</span>
        <Chevron />
      </Link>

      {MY_MENU_GROUPS.map((group) => <section key={group.id} className={styles.group} aria-labelledby={`my-${group.id}`} data-my-section={group.id}>
        <h2 id={`my-${group.id}`} className={styles.groupLabel} data-my-group-label="">{group.title}</h2>
        {group.note && <Link className={`${styles.card} ${styles.note}`} href={group.note.href} data-my-note={group.note.id}>
          <MenuIcon name={group.note.icon} className={styles.noteIcon} />
          <span className={styles.noteText} data-my-note-text=""><b>{group.note.title}</b><span>{group.note.line}</span></span>
          <Chevron />
        </Link>}
        <MenuRows rows={group.rows} />
      </section>)}

      <Link className={`${styles.card} ${styles.account}`} href={ACCOUNT_CARD.href} data-my-section="account" data-my-row={ACCOUNT_CARD.id}>
        <MenuIcon name={ACCOUNT_CARD.icon} className={styles.accountIcon} />
        <span className={styles.accountText}><b>{email ?? ACCOUNT_CARD.fallback}</b><span>{ACCOUNT_CARD.line}</span></span>
        <Chevron />
      </Link>
    </div>
  </TalkSideScreen>;
}
