"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ChevronUp, Search, UserPlus } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { TalkSheet } from "../../../components/talk-sheet";
import { PEOPLE_GROUPS, PERSON_NAME_MAX, addPerson, personHref, readPeople, searchPeople, type PeopleGroupId, type Person } from "../../../lib/people/store";
import { talkAskHref } from "../../../lib/talk/asks";
import { FriendsSlot } from "./FriendsSection";
import { PeopleIdeasSlot } from "./PeopleIdeas";
import { StaffLearnSlot } from "./LearnEntry";
import { StaffMapSlot } from "./StaffMapEntry";
import styles from "./people.module.css";
import { PEOPLE_FRAME, PeopleHead } from "./PeopleHead";


/*
 * 사람 탭 — 참고 앱 실측 2-5(값은 lib/talk/measured.json people · people.module.css):
 *   회색 바탕 · 머리줄 오른쪽 사람 추가 원 44(2-1 · 12-2) · 큰 제목 · 검색 알약 · 접히는 흰 카드 묶음(직원 · 거래처) · 사람 줄(얼굴 + 이름) · 빈 상태 카드(그림 + 굵은 제목 + 회색 설명 + 검정 알약).
 *   참고 앱 큰 제목 줄 오른쪽의 파란 글 단추는 '새 묶음'이다 — 우리 묶음은 정해져 있어(직원 · 거래처) 그 단추를 두지 않는다(lib/talk/measured-values-4.json).
 *   사람은 이 기기에만 저장한다(lib/people/store.ts). 줄을 누르면 사람 프로필(/plan/people/<번호> — 실측 12-4, 지우기는 프로필 ⋯ 메뉴).
 *   [직원 연결]은 대화 초안만 넣는다(직원 업무 이어받기는 따로 설계 중) — 표의 열쇠 ?ask=staff(lib/talk/asks.ts).
 *   친구(계정끼리 · 요청 · 수락 · 공개 범위 · 막기)는 FriendsSlot — 스위치가 꺼져 있으면 아무것도 그리지 않는다(FriendsSection.tsx).
 * 규칙 시험: scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs 규칙 ⑬
 */
export default function People({ ideas = false, staff = false, learn = false, friends = false }: {
  /** 직원 연결 아이디어 시안(스위치 PEOPLE_IDEAS_ENABLED · 기본 꺼짐 — lib/people/ideas.ts) */ ideas?: boolean;
  /** 일 지도 입구(직원 연결 1단계 · 스위치 STAFF_MAP_ENABLED · 기본 꺼짐 — lib/staff-map) */ staff?: boolean;
  /** 업무 가르치기 입구(직원 연결 2단계 · 스위치 STAFF_LEARN_ENABLED · 기본 꺼짐 — lib/staff-learn) */ learn?: boolean;
  /** 친구(계정끼리) 칸(스위치 PEOPLE_FRIENDS_ENABLED · 기본 꺼짐 — lib/people/friends.ts) */ friends?: boolean;
}) {
  const [people, setPeople] = useState<Person[]>([]);
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<Record<PeopleGroupId, boolean>>({ staff: false, partner: false });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [group, setGroup] = useState<PeopleGroupId>("staff");
  useEffect(() => { setPeople(readPeople(window.localStorage)); }, []);
  const shown = useMemo(() => searchPeople(people, query), [people, query]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!addPerson(window.localStorage, { name, group })) return;
    setPeople(readPeople(window.localStorage));
    setName(""); setAdding(false);
    setFolded((value) => ({ ...value, [group]: false }));
  };

  return <TalkSideScreen {...PEOPLE_FRAME} action={{ label: "사람 추가", icon: <UserPlus aria-hidden="true" />, onClick: () => setAdding(true), data: "people-add" }}>
    <div className={styles.screen} data-people="">
      <PeopleHead />
      <label className={styles.search} data-people-search="">
        <Search aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="이름, 묶음 검색" aria-label="사람 찾기" enterKeyHint="search" />
      </label>
      {/* 찾는 사람이 없으면 한 줄로 말한다(2026-12-07 사이트 점검 B-31: 묶음 숫자만 0 이 되고 아무 말이 없었다). 규칙 시험: scripts/site-check-tabs.test.ts */}
      {query.trim() && !shown.length ? <p className={styles.noMatch} role="status" data-people-no-match="">‘{query.trim()}’에 맞는 사람이 없어요</p> : null}
      <div className={styles.list}>
        {PEOPLE_GROUPS.map((item) => {
          const rows = shown.filter((person) => person.group === item.id), closed = folded[item.id];
          return <section key={item.id} className={styles.card} data-people-group={item.id} aria-label={item.label}>
            <button type="button" className={styles.groupHead} aria-expanded={!closed} onClick={() => setFolded((value) => ({ ...value, [item.id]: !value[item.id] }))} data-people-fold="">
              <span>{item.label}</span><span className={styles.count}>{rows.length}</span>
              <span className={styles.fold} aria-hidden="true"><ChevronUp /></span>
            </button>
            {!closed && rows.map((person) => <Link key={person.id} href={personHref(person.id)} className={styles.row} data-person="">
              <span className={styles.face} data-person-face="" aria-hidden="true">{person.name.slice(0, 1)}</span>
              <span className={styles.name} data-person-name="">{person.name}</span>
            </Link>)}
          </section>;
        })}
        <FriendsSlot on={friends} />
        <section className={`${styles.card} ${styles.empty}`} data-people-empty="">
          <svg className={styles.emptyArt} viewBox="0 0 78 78" aria-hidden="true">
            <circle cx="39" cy="39" r="39" fill="#F4F4F4" />
            <circle cx="32" cy="32" r="8" fill="#4C4C4C" />
            <path d="M18 56c1.4-8 7-12.5 14-12.5S44.6 48 46 56z" fill="#4C4C4C" />
            <circle cx="50" cy="34" r="6.5" fill="#B2B2B2" />
            <path d="M44.5 46.6c1.7-.8 3.6-1.2 5.5-1.2 6 0 10.6 3.8 11.8 10.6H49.6" fill="#B2B2B2" />
          </svg>
          <h2 className={styles.emptyTitle}>직원을 연결해 보세요</h2>
          <p className={styles.emptyText}>직원이 하던 업무를 대화에서 이어받을 수 있어요.</p>
          <Link href={talkAskHref("staff")} className={styles.emptyButton}>직원 연결</Link>
        </section>
        <StaffMapSlot on={staff} />
        <StaffLearnSlot on={learn} />
        <PeopleIdeasSlot on={ideas} />
      </div>
    </div>
    <TalkSheet name="people" title="사람 추가" open={adding} onClose={() => setAdding(false)}>
      <form className={styles.form} onSubmit={submit} data-people-form="">
        <input name="name" className={styles.field} value={name} onChange={(event) => setName(event.target.value)} maxLength={PERSON_NAME_MAX} placeholder="이름 또는 상호" aria-label="이름 또는 상호" autoComplete="off" />
        <div className={styles.picks} role="group" aria-label="묶음">
          {PEOPLE_GROUPS.map((item) => <button key={item.id} type="button" aria-pressed={group === item.id} onClick={() => setGroup(item.id)} data-people-pick={item.id}>{item.label}</button>)}
        </div>
        <button type="submit" className={styles.submit} disabled={!name.trim()}>추가</button>
      </form>
    </TalkSheet>
  </TalkSideScreen>;
}
