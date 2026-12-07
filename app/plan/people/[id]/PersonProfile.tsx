"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Ellipsis } from "lucide-react";
import { PEOPLE_GROUPS, PERSON_LEVELS, findPerson, personLevel, removePerson, updatePerson, type Person } from "../../../../lib/people/store";
import { personAskHref } from "../../../../lib/talk/asks";
import my from "../../my/my.module.css";
import { PersonDots } from "./PersonDots";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import { PersonEdit, type PersonEditWhat } from "./PersonEdit";
import styles from "./profile.module.css";
import { useBackLayer } from "../../../../lib/client/back-stack";

/*
 * 사람 프로필 — 사람 탭에서 사람을 누르면 연다. 참고 앱 실측(명세 10 §12-4 · 캡처 12-4-b · c, 값은 profile.module.css).
 *   얼굴 · 이름 · 설명 · 검정 알약 [AI에게 부탁하기](대화 초안 — 주소에는 사람 번호만, lib/talk/asks.ts) · 줄 카드 · ⋯ 메뉴
 *   줄 넷(실측 순서): ① 나와의 관계(적은 말, 없으면 '없음') ② 정보 공개 범위(→ 단계 화면 /level) ③ 연락처 그룹(사람 탭 묶음 직원 · 거래처) ④ AI에게 당부(없으면 '없음')
 *   ①③④ 를 누르면 고치는 시트(PersonEdit — 구현(대입) 공개 범위 '자세히' 시트 틀). 
 *   ⋯ 메뉴 세 줄(실측): 이름 바꾸기(시트) · 차단(확인 시트 — 앱 코드 confirm_destructive, 차단하면 [AI에게 부탁하기]가 없어지고 설명 줄이 바뀐다, 다시 누르면 '차단 풀기') ·
 *     연락처 삭제(빨강 — 차단과 같은 확인 시트로 한 번 묻고, [삭제]를 누르면 이 기기에서 지우고 사람 탭으로. 2026-12-07 사이트 점검 B-39: 예전엔 묻지 않고 지웠다).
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
  const [edit, setEdit] = useState<PersonEditWhat | null>(null);
  useEffect(() => {
    const found = findPerson(window.localStorage, id);
    if (found) setPerson(found); else router.replace("/plan/people");
  }, [id, router]);
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(menu, () => setMenu(false));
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
  const change = (patch: Parameters<typeof updatePerson>[2] & { remove?: true }) => { if (patch.remove) { remove(); return; } const next = updatePerson(window.localStorage, person.id, patch); if (next) setPerson(next); setEdit(null); setMenu(false); };
  return <main className={styles.screen} data-person-profile={person.id} data-screen-bg="white">
    <ScreenBackdrop />
    <header className={styles.head}>
      <Link href="/plan/people" className={my.subBack} aria-label="사람으로 돌아가기" data-person-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
      <button type="button" className={styles.more} aria-label="더 보기" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((open) => !open)} data-person-more=""><Ellipsis size={24} strokeWidth={2} aria-hidden="true" /></button>
      {menu && <>
        <button type="button" className={styles.menuScrim} aria-label="메뉴 닫기" onClick={() => setMenu(false)} />
        <ul className={styles.menu} role="menu" data-person-menu="">
          <li role="none"><button type="button" role="menuitem" onClick={() => { setMenu(false); setEdit("name"); }} data-person-rename="">이름 바꾸기</button></li>
          <li role="none"><button type="button" role="menuitem" onClick={() => { if (person.blocked) change({ blocked: false }); else { setMenu(false); setEdit("block"); } }} data-person-block="">{person.blocked ? "차단 풀기" : "차단"}</button></li>
          <li role="none"><button type="button" role="menuitem" data-danger="" onClick={() => { setMenu(false); setEdit("remove"); }} data-person-remove="">연락처 삭제</button></li>
        </ul>
      </>}
    </header>
    <section className={styles.top}>
      <span className={styles.face} aria-hidden="true" data-person-big-face="">{person.name.slice(0, 1)}</span>
      <h1 className={styles.name} data-page-title="">{person.name}</h1>
      {person.blocked
        ? <p className={styles.line} data-person-blocked="">차단한 사람이에요. AI가 {person.name}님 일을 맡지 않아요.</p>
        : <><p className={styles.line}>AI에게 {person.name}님과 관련된 일을 맡길 수 있어요.</p>
          <Link href={personAskHref(person.id)} className={styles.ask} data-person-ask="">AI에게 부탁하기</Link></>}
    </section>
    <div className={styles.card} data-person-card="">
      <button type="button" className={styles.row} onClick={() => setEdit("relation")} data-person-row="relation"><span className={styles.label}>나와의 관계</span><span className={styles.value}>{person.relation ?? "없음"}</span><ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" /></button>
      <Link href={`/plan/people/${encodeURIComponent(person.id)}/level`} className={styles.row} data-person-row="level">
        <span className={styles.label}>정보 공개 범위</span>
        <span className={styles.value}><PersonDots on={level.dots} size={8} off="#AFAFAF" />{level.name}</span>
        <ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
      </Link>
      <button type="button" className={styles.row} onClick={() => setEdit("group")} data-person-row="group"><span className={styles.label}>연락처 그룹</span><span className={styles.value}>{group}</span><ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" /></button>
      <button type="button" className={styles.row} onClick={() => setEdit("note")} data-person-row="note"><span className={styles.label}>AI에게 당부</span><span className={`${styles.value} ${styles.noteValue}`}>{person.note ?? "없음"}</span><ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" /></button>
    </div>
    {edit && <PersonEdit person={person} what={edit} onSave={change} onClose={() => setEdit(null)} />}
  </main>;
}
