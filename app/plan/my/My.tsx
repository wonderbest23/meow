import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { APPS_HREF } from "../../../lib/connect/apps";
import type { UsageSummary } from "../../../lib/prefs/usage-period";
import { ACCOUNT_CARD, CONTROL_SCREENS, isAction, isControl, isSoon, MY_MENU_GROUPS, type MenuRow } from "../../../lib/prefs/settings-menu";
import { AiConsentValue } from "../../../components/ai-consent/AiConsentSetting";
import { t, type Locale } from "../../../lib/i18n";
import { LocaleProvider } from "../../../lib/i18n/client";
import { localGroup, localRows } from "../../../lib/i18n/settings";
import { EraseRow } from "./EraseRow";
import { MenuIcon } from "./MenuIcon";
import { AppOnlyRow } from "./AppOnlyRow";
import styles from "./my.module.css";
import { MY_FRAME, MyHead } from "./MyHead";

/*
 * 내 설정 화면 — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-7 · 원본 캡처). 순서 · 묶음 · 줄은 lib/prefs/settings-menu.ts 의 표.
 *   우리 모양(2026-12-08 사장님 "카피캣 소리 듣고 싶지 않다" — lib/look/own-look.json my.*): 계정 카드가 맨 위 · 묶음 이름 '앱 설정' · '도움받기' · '오늘 n% 썼어요'.
 *   회색 바탕 #F7F7F7 + 흰 카드 r20 · 카드 사이 12 · 큰 제목 22
 *   사용량 카드   제목 17 #111 + 오른쪽 '쓴 수/한도' 13 #999 / 막대 8(검정 / #EEE). 같은 양을 퍼센트 · 횟수 · 한도 문장으로 되풀이하지 않는다(2026-12-29 화면 점검)
 *                 다 썼으면 막대 아래에 언제 다시 차는지 한 줄. 쓴 양을 읽지 못하면 막대 없이 한도만(지어내지 않는다). 한도 값은 계정 한도 표(lib/account-limits.ts)
 *                 참고 앱의 아래 줄(초기화 표 링크)은 우리에게 그 기능이 없어 만들지 않는다
 *   연결 카드     제목 + 개수(#7F7F7F) / 연결한 서비스 이름 + › → 기존 '앱 · 서비스 연결' 화면(연결 추가 · 끊기는 그 화면에서). 연결한 것이 없으면 제목과 › 만
 *   묶음          라벨 14 #949494(카드 안쪽 글과 같은 자리) + (안내 카드) + 줄 카드: 줄 53 = 아이콘 + 이름 17 #000 + › #B2B2B2, 줄 사이 구분선은 글 시작점부터
 *                 아직 없는 설정(표의 soon)은 되게 될 때까지 그리지 않는다 — 표에서 주소 줄이 되면 저절로 보인다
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
      : isSoon(row) ? null
      : row.app ? <AppOnlyRow key={row.id}><RowLink row={row} /></AppOnlyRow>
      : <RowLink key={row.id} row={row} />)}
    {extra}
  </div>;
}

export default function My({ account = null, usage, connections, email, operatorRows = [], locale = "ko", localeRow, servedAt }: { /** 이 화면의 주인(서버가 화면을 그릴 때 확인한 계정 값 — app/plan/my/page.tsx) */ account?: string | null; usage: Pick<UsageSummary, "percent" | "headline" | "detail" | "used" | "limit" | "exhausted">; connections: ReadonlyArray<MyConnection> | null; email: string | null; /** 운영자 + 새 스위치일 때만 개인정보 · 보안 묶음 끝에 붙는 줄(연결 권한 · 공유 · 금고 사용 기록 · 계정 보호) */ operatorRows?: ReadonlyArray<MenuRow>; /** 화면 언어(lib/i18n/server.ts requestLocale) — 스위치가 꺼져 있으면 언제나 ko */ locale?: Locale; /** 언어 줄(운영자 + I18N_ENABLED=1 일 때만) — 앱 사용 묶음 끝 */ localeRow?: ReactNode; /** 서버가 그린 때 — 미리 받은 화면이 오래됐으면 보인 뒤 새로 받는다(사용량 · 연결 이름) */ servedAt?: number }) {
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
          {usage.percent !== null && <span className={styles.usageCount} data-my-usage-count="">{usage.used}/{usage.limit}</span>}
        </div>
        {usage.percent !== null && <div className={styles.meter} role="progressbar" aria-label={t(locale, "my.usage.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} aria-valuetext={t(locale, "my.usage.percent", { n: usage.percent })} data-my-meter=""><i style={{ width: `${usage.percent}%` }} /></div>}
        {(usage.percent === null || usage.exhausted) && <p className={styles.usageNote} data-my-usage-note="">{usage.percent === null ? usage.headline : usage.detail}</p>}
      </section>

      <Link className={`${styles.card} ${styles.conn}`} href={APPS_HREF} data-my-section="links" data-my-connections="">
        <span className={styles.connHead}><b>{t(locale, "my.connections.title")}</b>{connections?.length ? <span className={styles.connCount}>{t(locale, "my.connections.count", { n: connections.length })}</span> : null}</span>
        {connections?.length ? <span className={styles.connNames}>{connections.map((item, index) => <span key={item.id} data-my-connection={item.id}>{index ? " · " : ""}{item.name}</span>)}</span> : null}
        <Chevron />
      </Link>

      {MY_MENU_GROUPS.map((base) => localGroup(base, locale)).map((group) => <section key={group.id} className={styles.group} aria-labelledby={`my-${group.id}`} data-my-section={group.id}>
        <h2 id={`my-${group.id}`} className={styles.groupLabel} data-my-group-label="">{group.title}</h2>
        {group.note && <Link className={`${styles.card} ${styles.note}`} href={group.note.href} data-my-note={group.note.id}>
          <MenuIcon name={group.note.icon} className={styles.noteIcon} />
          <span className={styles.noteText} data-my-note-text=""><b>{group.note.title}</b></span>
          <Chevron />
        </Link>}
        <MenuRows locale={locale} account={account} rows={group.id === "privacy" ? [...group.rows, ...localRows(operatorRows, locale)] : group.rows} extra={group.id === "app" ? localeRow : undefined} />
      </section>)}

    </div>
    </LocaleProvider>
  </TalkSideScreen>;
}
