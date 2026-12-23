import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { APPS_HREF } from "../../../lib/connect/apps";
import { ACCOUNT_CARD, CONTROL_SCREENS, isAction, isControl, isSoon, MY_MENU_GROUPS, type MenuRow } from "../../../lib/prefs/settings-menu";
import { AiConsentValue } from "../../../components/ai-consent/AiConsentSetting";
import { t, type Locale } from "../../../lib/i18n";
import { LocaleProvider } from "../../../lib/i18n/client";
import { localGroup, localRows } from "../../../lib/i18n/settings";
import { EraseRow } from "./EraseRow";
import { MenuIcon } from "./MenuIcon";
import { SoonRow } from "./SoonRow";
import { AppOnlyRow } from "./AppOnlyRow";
import styles from "./my.module.css";
import { MY_FRAME, MyHead } from "./MyHead";

/*
 * 내 설정 화면 — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-7 · 원본 캡처). 순서 · 묶음 · 줄은 lib/prefs/settings-menu.ts 의 표.
 *   우리 모양(2026-12-08 사장님 "카피캣 소리 듣고 싶지 않다" — lib/look/own-look.json my.*): 계정 카드가 맨 위 · 묶음 이름 '앱 설정' · '도움받기' · '오늘 n% 썼어요'.
 *   회색 바탕 #F7F7F7 + 흰 카드 r20 · 카드 사이 12 · 큰 제목 22
 *   사용량 카드   제목 17 #111 + 오른쪽 '오늘 n% 썼어요' 13 #999 / 안내 13 #B7B7B7 / 막대 8(검정 / #EEE). 쓴 양을 읽지 못하면 %와 막대 없이 한도만(지어내지 않는다)
 *                 맨 아래 맡긴 일 한도 한 줄(안내와 같은 글 모양) — 대화 한도와 같이 계정 한도 표(lib/account-limits.ts)에서, 운영자면 운영자 한도라고
 *                 참고 앱의 아래 줄(초기화 표 링크)은 우리에게 그 기능이 없어 만들지 않는다
 *   연결 카드     제목 + 개수(#7F7F7F) / 연결한 서비스 이름 + › → 기존 '앱 · 서비스 연결' 화면(연결 추가 · 끊기는 그 화면에서)
 *   묶음          라벨 14 #949494(카드 안쪽 글과 같은 자리) + (안내 카드) + 줄 카드: 줄 53 = 아이콘 + 이름 17 #000 + › #B2B2B2, 줄 사이 구분선은 글 시작점부터
 *                 바꾸는 설정 줄(AI 국외 이전 동의)은 같은 줄 + 오른쪽 회색 값 15 #7D7D7D → 하위 화면의 스위치(실측 12-3 계정 보호 → 앱 잠금)
 *   계정 카드     (맨 위) 얼굴 아이콘 + 이메일(없으면 '내 계정') + 회색 한 줄 + ›
 *   언어          글은 lib/i18n 의 표(t)에서 — 한국어 표는 지금 글자 그대로. 메뉴 줄 이름은 그릴 때 줄 id 로 바꾼다(lib/i18n/settings.ts). 언어 줄은 운영자 + I18N_ENABLED=1 일 때만(page.tsx)
 * 규칙 시험: scripts/settings-menu.test.ts · scripts/prefs-autonomy.test.ts · scripts/ui-rules.mjs('내 설정' — 실측 치수를 getComputedStyle 로)
 */
/** 화면 제목 = 아래 탭 줄 다섯째 칸 · 서랍 줄 이름(lib/talk/entry.ts 한 곳) */

export type MyConnection = { id: string; name: string };

const Chevron = () => <ChevronRight className={styles.chev} size={20} aria-hidden="true" data-my-chev="" />;

function RowLink({ row }: { row: Extract<MenuRow, { href: string }> }) {
  return <Link className={styles.row} href={row.href} data-my-row={row.id}>
    <MenuIcon name={row.icon} className={styles.rowIcon} />
    <span className={styles.rowLabel} data-my-row-label="">{row.label}</span>
    <Chevron />
  </Link>;
}

function MenuRows({ rows, locale, extra, account }: { rows: ReadonlyArray<MenuRow>; locale: Locale; /** 묶음 카드 끝에 붙는 줄(앱 사용의 언어 줄) */ extra?: ReactNode; /** 이 화면의 주인 — 지우기 줄이 함께 실어 보낸다 */ account: string | null }) {
  return <div className={`${styles.card} ${styles.rows}`} data-my-group-rows="">
    {rows.map((row) => isAction(row) ? <EraseRow key={row.id} kind={row.action === "erase-talk" ? "talk" : "offers"} account={account} />
      : isControl(row) ? <Link key={row.id} className={styles.row} href={CONTROL_SCREENS[row.control]} data-my-row={row.id} data-my-control={row.id}>
        <MenuIcon name={row.icon} className={styles.rowIcon} />
        <span className={styles.rowLabel} data-my-row-label="">{row.label}</span>
        {row.control === "ai-consent" && <AiConsentValue className={styles.rowValue} />}
        <Chevron />
      </Link>
      : isSoon(row) ? <SoonRow key={row.id} id={row.id} label={row.label} icon={row.icon} now={row.now} badge={t(locale, "my.soon")} line={t(locale, "my.soon.line", { now: row.now })} />
      : row.app ? <AppOnlyRow key={row.id}><RowLink row={row} /></AppOnlyRow>
      : <RowLink key={row.id} row={row} />)}
    {extra}
  </div>;
}

export default function My({ account = null, usage, limits, operator = false, connections, email, operatorRows = [], locale = "ko", localeRow, servedAt }: { /** 이 화면의 주인(서버가 화면을 그릴 때 확인한 계정 값 — app/plan/my/page.tsx) */ account?: string | null; usage: { percent: number | null; headline: string; detail: string }; /** 이 계정의 하루 한도(lib/account-limits.ts — 막는 곳과 같은 표) */ limits?: { talkTurns: number; workStarts: number }; /** 운영자 계정이면 맡긴 일 줄이 운영자 한도라고 말한다 */ operator?: boolean; connections: ReadonlyArray<MyConnection> | null; email: string | null; /** 운영자 + 새 스위치일 때만 개인정보 · 보안 묶음 끝에 붙는 줄(연결 권한 · 공유 · 금고 사용 기록 · 계정 보호) */ operatorRows?: ReadonlyArray<MenuRow>; /** 화면 언어(lib/i18n/server.ts requestLocale) — 스위치가 꺼져 있으면 언제나 ko */ locale?: Locale; /** 언어 줄(운영자 + I18N_ENABLED=1 일 때만) — 앱 사용 묶음 끝 */ localeRow?: ReactNode; /** 서버가 그린 때 — 미리 받은 화면이 오래됐으면 보인 뒤 새로 받는다(사용량 · 연결 이름) */ servedAt?: number }) {
  const connected = connections?.length ?? null;
  const title = t(locale, "my.title");
  return <TalkSideScreen title={title} {...MY_FRAME} servedAt={servedAt}>
    <LocaleProvider locale={locale}>
    <div className={styles.screen} data-my-screen="" lang={locale}>
      <MyHead title={title} />

      {/* 계정 카드가 맨 위 — 우리 모양(참고 앱은 맨 아래 · lib/look/own-look.json my.layout) */}
      <Link className={`${styles.card} ${styles.account}`} href={ACCOUNT_CARD.href} data-my-section="account" data-my-row={ACCOUNT_CARD.id}>
        <MenuIcon name={ACCOUNT_CARD.icon} className={styles.accountIcon} />
        <span className={styles.accountText}><b>{email ?? t(locale, "my.account.fallback")}</b><span>{t(locale, "my.account.line")}</span></span>
        <Chevron />
      </Link>

      <section className={`${styles.card} ${styles.usage}`} aria-labelledby="my-usage" data-my-section="usage">
        <div className={styles.usageHead}>
          <h2 id="my-usage">{t(locale, "my.usage.title")}</h2>
          {usage.percent !== null && <span className={styles.usagePct} data-my-usage-pct="">{t(locale, "my.usage.percent", { n: usage.percent })}</span>}
        </div>
        <p className={styles.usageNote} data-my-usage-note="">{usage.percent === null ? t(locale, "my.usage.joined", { headline: usage.headline, detail: usage.detail }) : usage.detail}</p>
        {usage.percent !== null && <div className={styles.meter} role="progressbar" aria-label={t(locale, "my.usage.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} data-my-meter=""><i style={{ width: `${usage.percent}%` }} /></div>}
        {/* 맡긴 일 한도 — 막는 곳(작업 시작 문)과 같은 표에서. 운영자 계정이면 운영자 한도라고(2026-12-06 운영: 운영자도 손님 한도처럼 보였다 — scripts/account-limits.test.ts) */}
        {limits && <p className={styles.usageWork} data-my-usage-work="">{t(locale, operator ? "my.usage.work.operator" : "my.usage.work", { n: limits.workStarts })}</p>}
      </section>

      <Link className={`${styles.card} ${styles.conn}`} href={APPS_HREF} data-my-section="links" data-my-connections="">
        <span className={styles.connHead}><b>{t(locale, "my.connections.title")}</b>{connected !== null && <span className={styles.connCount}>{t(locale, "my.connections.count", { n: connected })}</span>}</span>
        <span className={styles.connNames}>{connections?.length
          ? connections.map((item, index) => <span key={item.id} data-my-connection={item.id}>{index ? " · " : ""}{item.name}</span>)
          : connected === 0 ? t(locale, "my.connections.none") : t(locale, "my.connections.unknown")}</span>
        <Chevron />
      </Link>

      {MY_MENU_GROUPS.map((base) => localGroup(base, locale)).map((group) => <section key={group.id} className={styles.group} aria-labelledby={`my-${group.id}`} data-my-section={group.id}>
        <h2 id={`my-${group.id}`} className={styles.groupLabel} data-my-group-label="">{group.title}</h2>
        {group.note && <Link className={`${styles.card} ${styles.note}`} href={group.note.href} data-my-note={group.note.id}>
          <MenuIcon name={group.note.icon} className={styles.noteIcon} />
          <span className={styles.noteText} data-my-note-text=""><b>{group.note.title}</b><span>{group.note.line}</span></span>
          <Chevron />
        </Link>}
        <MenuRows locale={locale} account={account} rows={group.id === "privacy" ? [...group.rows, ...localRows(operatorRows, locale)] : group.rows} extra={group.id === "app" ? localeRow : undefined} />
      </section>)}

    </div>
    </LocaleProvider>
  </TalkSideScreen>;
}
