"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Ellipsis } from "lucide-react";
import { PEOPLE_GROUPS, PERSON_LEVELS, findPerson, personLevel, removePerson, type Person } from "../../../../lib/people/store";
import { personAskHref } from "../../../../lib/talk/asks";
import my from "../../my/my.module.css";
import { PersonDots } from "./PersonDots";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import styles from "./profile.module.css";

/*
 * 사람 프로필 — 사람 탭에서 사람을 누르면 연다. 참고 앱 실측(명세 10 §12-4 · 캡처 12-4-b · c, 값은 profile.module.css).
 *   얼굴 · 이름 · 설명 · 검정 알약 [AI에게 부탁하기](대화 초안 — 주소에는 사람 번호만, lib/talk/asks.ts) · 줄 카드 · ⋯ 메뉴
 *   줄: 나와의 관계(= 사람 탭 묶음 직원 · 거래처, 보기만) · 정보 공개 범위(→ 단계 화면 /level)
 *   참고 앱의 나머지 줄(연락처 그룹 · AI 당부)과 메뉴(이름 바꾸기 · 차단)는 다음 화면을 재지 못해 만들지 않았다(실측 대기). 우리 묶음은 고정 둘이라 '연락처 그룹'은 '관계' 줄 하나로 본다.
 *   ⋯ → '연락처 삭제' 하나: 이 기기에서 지우고 사람 탭으로(사람은 이 기기에만 있다 — lib/people/store.ts).
 * 사람을 못 찾으면(다른 기기 · 지운 뒤 뒤로 가기) 사람 탭으로 돌아간다. 규칙 시험: scripts/person-profile.test.ts · 화면 규칙 ⑱
 */
/** 들어가는 동안 · 이 기기 목록을 읽기 전 — 진짜 화면과 같은 머리(← · ⋯)만 먼저 그린다(route-loading 시험) */
export function PersonProfileLoading() {
  return <main className={styles.screen} aria-busy="true" data-person-profile="" data-screen-bg="white">
    <ScreenBackdrop />
    <header className={styles.head}>
      <Link href="/plan/people" className={my.subBack} aria-label="사람으로 돌아가기"><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
      <span className={styles.more} aria-hidden="true"><Ellipsis size={24} strokeWidth={2} /></span>
    </header>
  </main>;
}

export default function PersonProfile({ id }: { id: string }) {
  const router = useRouter();
  const [person, setPerson] = useState<Person | null>(null);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const found = findPerson(window.localStorage, id);
    if (found) setPerson(found); else router.replace("/plan/people");
  }, [id, router]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  if (!person) return <PersonProfileLoading />;

  const level = PERSON_LEVELS[personLevel(person) - 1];
  const group = PEOPLE_GROUPS.find((item) => item.id === person.group)?.label ?? "";
  const remove = () => { removePerson(window.localStorage, person.id); router.replace("/plan/people"); };
  return <main className={styles.screen} data-person-profile={person.id} data-screen-bg="white">
    <ScreenBackdrop />
    <header className={styles.head}>
      <Link href="/plan/people" className={my.subBack} aria-label="사람으로 돌아가기" data-person-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
      <button type="button" className={styles.more} aria-label="더 보기" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((open) => !open)} data-person-more=""><Ellipsis size={24} strokeWidth={2} aria-hidden="true" /></button>
      {menu && <>
        <button type="button" className={styles.menuScrim} aria-label="메뉴 닫기" onClick={() => setMenu(false)} />
        <ul className={styles.menu} role="menu" data-person-menu="">
          <li role="none"><button type="button" role="menuitem" data-danger="" onClick={remove} data-person-remove="">연락처 삭제</button></li>
        </ul>
      </>}
    </header>
    <section className={styles.top}>
      <span className={styles.face} aria-hidden="true" data-person-big-face="">{person.name.slice(0, 1)}</span>
      <h1 className={styles.name} data-page-title="">{person.name}</h1>
      <p className={styles.line}>AI에게 {person.name}님과 관련된 일을 맡길 수 있어요.</p>
      <Link href={personAskHref(person.id)} className={styles.ask} data-person-ask="">AI에게 부탁하기</Link>
    </section>
    <div className={styles.card} data-person-card="">
      <div className={styles.row} data-person-row="relation"><span className={styles.label}>나와의 관계</span><span className={styles.value}>{group}</span></div>
      <Link href={`/plan/people/${encodeURIComponent(person.id)}/level`} className={styles.row} data-person-row="level">
        <span className={styles.label}>정보 공개 범위</span>
        <span className={styles.value}><PersonDots on={level.dots} size={8} off="#AFAFAF" />{level.name}</span>
        <ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
      </Link>
    </div>
  </main>;
}
