"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, MonitorSmartphone, Search, ShieldCheck, SlidersHorizontal, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AppButton } from "../../../components/app-button";
import { FieldGroup } from "../../../components/app-field";
import { SettingsCard, SettingsHeader, SettingsRow, SettingsSection } from "../../../components/settings-row";
import { SETTINGS_MENU_GROUPS } from "../SettingsMenu";
import { useAccount } from "../use-account";
import styles from "./settings.module.css";

/*
 * 계정 설정 목록 — 휴대폰(시안 MSettings, lovable 실측 2026-11-01): ✕ · 제목 16/500(머리는 AppFrame) → 검색 32 r8 → 목록 48px(아이콘 20 + 16px)
 * 휴대폰 목록은 PC 왼쪽 설정 메뉴와 같은 묶음(SETTINGS_MENU_GROUPS: 계정 · 알림·도움)에 이 기기 설정(보안 · 기기 및 앱)을 더한다.
 * 예전엔 네 줄 뒤 큰 빈칸과 맨 아래 꽉 찬 '사업 설정' 단추만 있었고, PC 메뉴의 결제 내역 · 알림 설정 · 고객센터 · 약관 줄이 휴대폰에 없었다(손님 여정 3회차 점검 2위).
 * PC 는 왼쪽 설정 메뉴가 있으니 네 항목을 행 카드로 보인다.
 * 2차 시안(사장님 2026-12-16 — 우리가 정한 값 lib/look/sub-v2-account.json · 규칙 시험 scripts/rule-sub-v2-account.test.ts), 휴대폰만:
 *   프로필 카드(얼굴 원 + 이메일 — 왼쪽 메뉴와 같은 계정 읽기(use-account), 모르면 화면 이름) → 검색 → 자주 쓰는 넷(TILE_KEYS)은 아이콘 타일 → 나머지는 아이콘 + › 줄 목록.
 *   타일 · 줄은 모두 같은 메뉴 표(MOBILE_GROUPS)에서 나온다 — 줄을 더하거나 빼지 않는다. 찾는 중에는 예전처럼 묶음 목록(타일 · 줄 모두에서 찾는다).
 * 각 항목은 지금 있는 설정만 모은다(없는 설정을 만들지 않는다) — 무엇이 어디로 가는지는 docs/design/lovable-구조-시안-2026-10-31.md.
 */
/* 휴대폰 목록 — PC 메뉴 묶음 + 이 기기. '내 계정'은 PC 메뉴에서 얼굴 글자라 여기서는 사람 아이콘 */
const DEVICE_GROUP = { label: "보안·기기", items: [
  { key: "security", href: "/plan/settings/security", label: "보안", icon: ShieldCheck, words: "로그아웃 탈퇴 계정 삭제" },
  { key: "devices", href: "/plan/settings/devices", label: "기기 및 앱", icon: MonitorSmartphone, words: "앱 아이폰 안드로이드 브라우저 화면 글자 크기" },
] };
const MOBILE_GROUPS = [...SETTINGS_MENU_GROUPS.map(group => ({ label: group.label, items: group.items.map(item => ({ key: item.key as string, href: item.href, label: item.label, icon: item.icon ?? UserRound, words: item.words })) })), DEVICE_GROUP];
/* 타일로 올리는 자주 쓰는 넷 — 메뉴 표에 있는 줄만 타일이 된다(표에서 빠지면 타일도 없다). 나머지 줄은 모두 아래 목록에 */
const TILE_KEYS = ["me", "payments", "alerts", "security"];
const ALL = MOBILE_GROUPS.flatMap((group) => group.items);
const TILES = TILE_KEYS.flatMap((key) => ALL.filter((item) => item.key === key));
const REST = ALL.filter((item) => !TILE_KEYS.includes(item.key));
const TITLE = "계정 설정";

const ITEMS: Array<{ href: string; label: string; description: string; icon: LucideIcon; words: string }> = [
  { href: "/plan/me", label: "내 계정", description: "이메일 · 이용 상태 · 내 사업 · 결제 내역", icon: UserRound, words: "이메일 이용 상태 사업 결제 환불 영수증" },
  { href: "/plan/settings/preferences", label: "환경설정", description: "상담 단추 알림 숫자 · 문의 알림 번호", icon: SlidersHorizontal, words: "알림 문의 문자 번호 상담" },
  { href: "/plan/settings/security", label: "보안", description: "로그아웃 · 회원 탈퇴", icon: ShieldCheck, words: "로그아웃 탈퇴 계정 삭제" },
  { href: "/plan/settings/devices", label: "기기 및 앱", description: "지금 쓰는 기기 · 화면 설정", icon: MonitorSmartphone, words: "앱 아이폰 안드로이드 브라우저 화면 글자 크기" },
];

export default function SettingsIndex() {
  const [query, setQuery] = useState("");
  /* 프로필 카드의 이메일 — 왼쪽 메뉴 · 프로필 단추가 이미 읽는 계정 답을 같이 쓴다(새 서버 길 없음) */
  const account = useAccount();
  const email = account?.authenticated ? account.email : null;
  const input = useRef<HTMLInputElement>(null);
  /* 내 계정 화면 머리의 검색 단추(?search=1)로 오면 검색칸에 바로 초점 */
  useEffect(() => { if (new URL(window.location.href).searchParams.get("search") === "1") input.current?.focus(); }, []);
  const q = query.trim().toLowerCase();
  const items = ITEMS.filter(item => !q || `${item.label} ${item.description} ${item.words}`.toLowerCase().includes(q));
  const groups = MOBILE_GROUPS.map(group => ({ ...group, items: group.items.filter(item => !q || `${item.label} ${item.words}`.toLowerCase().includes(q)) })).filter(group => group.items.length);
  return <div className={styles.index}>
    <SettingsHeader title={TITLE} description="계정과 이 기기에서 쓰는 설정을 모았어요." mobile="hidden" />
    <div className={styles.profile} data-settings-profile="">
      <span className={styles.face} aria-hidden="true"><UserRound /></span>
      <p className={styles.profileName}>{email ?? TITLE}</p>
    </div>
    <FieldGroup as="label" className={styles.search} data-size="compact">
      <Search size={18} strokeWidth={1.8} aria-hidden="true" />
      <input ref={input} type="search" placeholder="설정 검색" aria-label="설정 검색" value={query} onChange={event => setQuery(event.target.value)} />
    </FieldGroup>
    {/* 휴대폰 — 타일 넷 + 줄 목록. 찾는 중에는 묶음 목록(묶음 제목은 PC 메뉴와 같은 이름) */}
    <nav className={styles.list} aria-label="계정 설정 목록">
      {q ? groups.map(group => <div key={group.label} className={styles.group}><p className={styles.grp}>{group.label}</p>
        {group.items.map(item => { const Icon = item.icon; return <Link key={item.key} href={item.href} className={styles.item}><Icon aria-hidden="true" /><span>{item.label}</span><ChevronRight className={styles.chev} aria-hidden="true" /></Link>; })}
      </div>) : <>
        <div className={styles.tiles} data-settings-tiles="">
          {TILES.map((item) => { const Icon = item.icon; return <Link key={item.key} href={item.href} className={styles.tile} data-settings-tile={item.key}><Icon aria-hidden="true" /><span>{item.label}</span></Link>; })}
        </div>
        <div className={styles.rows}>
          {REST.map((item) => { const Icon = item.icon; return <Link key={item.key} href={item.href} className={styles.item}><Icon aria-hidden="true" /><span>{item.label}</span><ChevronRight className={styles.chev} aria-hidden="true" /></Link>; })}
        </div>
      </>}
      {!groups.length && <p className={styles.none} role="status">찾는 설정이 없어요. 다른 낱말로 찾아 보세요.</p>}
    </nav>
    {/* PC 행 카드 */}
    <div className={styles.pcOnly}>
      <SettingsSection label="계정 설정 목록">
        <SettingsCard>
          {items.length ? items.map(item => <SettingsRow key={item.href} title={item.label} description={item.description} control={<AppButton href={item.href} variant="soft" size="compact" aria-label={`${item.label} 열기`}>열기</AppButton>} />)
            : <SettingsRow title="찾는 설정이 없어요" description="다른 낱말로 찾아 보세요." />}
        </SettingsCard>
      </SettingsSection>
    </div>
  </div>;
}
