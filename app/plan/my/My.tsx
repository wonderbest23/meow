import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { APPS_ADD_HREF, APPS_HREF, APPS_TITLE } from "../../../lib/connect/apps";
import { ACCOUNT_CARD, isControl, isSoon, MY_MENU_GROUPS, type MenuRow } from "../../../lib/prefs/settings-menu";
import { AiConsentRow } from "../../../components/ai-consent/AiConsentRow";
import { MenuIcon } from "./MenuIcon";
import { SoonRow } from "./SoonRow";
import { AppFace } from "./apps/AppParts";
import styles from "./my.module.css";

/*
 * 내 설정 화면 — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-7 · 원본 캡처). 순서 · 묶음 · 줄은 lib/prefs/settings-menu.ts 의 표.
 *   회색 바탕 #F7F7F7 + 흰 카드 r20 · 카드 사이 12 · 큰 제목 22
 *   사용량 카드   제목 17 #111 + 오른쪽 'n% 사용' 13 #999 / 안내 13 #B7B7B7 / 막대 8(검정 / #EEE). 쓴 양을 읽지 못하면 %와 막대 없이 한도만(지어내지 않는다)
 *                 참고 앱의 아래 줄(초기화 표 링크)은 우리에게 그 기능이 없어 만들지 않는다
 *   연결 카드     '연결된 앱' 제목 + 개수(#7F7F7F) / 앱 원(이름 첫 글자 — 로고 그림을 가져오지 않는다) + (+) › (실측 2-7). 카드 → 연결된 앱(/plan/my/apps), (+) → 연결 추가
 *                 앱 원 크기는 사람 탭 얼굴 원 40(실측 2-5)을 빌렸다 — 이 카드의 원 크기는 실측이 없다(PR 본문 '실측 없음')
 *   묶음          라벨 14 #949494(카드 안쪽 글과 같은 자리) + (안내 카드) + 줄 카드: 줄 53 = 아이콘 + 이름 17 #000 + › #B2B2B2, 줄 사이 구분선은 글 시작점부터
 *   계정 카드     얼굴 아이콘 + 이메일(없으면 '내 계정') + 회색 한 줄 + ›
 * 규칙 시험: scripts/settings-menu.test.ts · scripts/prefs-autonomy.test.ts · scripts/ui-rules.mjs('내 설정' — 실측 치수를 getComputedStyle 로)
 */
export const MY_TITLE = "내 설정";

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

export default function My({ usage, connections, email }: { usage: { percent: number | null; headline: string; detail: string }; connections: ReadonlyArray<MyConnection> | null; email: string | null }) {
  const connected = connections?.length ?? null;
  return <TalkSideScreen title={MY_TITLE} current="my">
    <div className={styles.screen} data-my-screen="">
      <h1 className={styles.bigTitle}>{MY_TITLE}</h1>

      <section className={`${styles.card} ${styles.usage}`} aria-labelledby="my-usage" data-my-section="usage">
        <div className={styles.usageHead}>
          <h2 id="my-usage">오늘 사용량</h2>
          {usage.percent !== null && <span className={styles.usagePct} data-my-usage-pct="">{usage.percent}% 사용</span>}
        </div>
        <p className={styles.usageNote} data-my-usage-note="">{usage.percent === null ? `${usage.headline}. ${usage.detail}` : usage.detail}</p>
        {usage.percent !== null && <div className={styles.meter} role="progressbar" aria-label="오늘 사용량" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} data-my-meter=""><i style={{ width: `${usage.percent}%` }} /></div>}
      </section>

      <div className={`${styles.card} ${styles.conn}`} data-my-section="links">
        <Link className={styles.connLink} href={APPS_HREF} data-my-connections="">
          <span className={styles.connHead}><b>{APPS_TITLE}</b>{connected !== null && <span className={styles.connCount}>{connected}개</span>}</span>
        </Link>
        <span className={styles.connFaces}>
          {connections?.slice(0, 5).map((item) => <span key={item.id} title={item.name} data-my-connection={item.id}><AppFace name={item.name} /></span>)}
          <Link className={styles.appsPlus} href={APPS_ADD_HREF} aria-label="연결 추가" data-my-apps-plus=""><Plus size={20} strokeWidth={1.75} aria-hidden="true" /></Link>
        </span>
        <Chevron />
      </div>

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
