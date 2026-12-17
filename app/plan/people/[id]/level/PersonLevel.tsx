"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useDialogFocus } from "../../../../../components/use-dialog-focus";
import sheetStyles from "../../../../../components/talk-sheet.module.css";
import { PERSON_LEVELS, findPerson, personLevel, setPersonLevel, type Person, type PersonLevel as Level } from "../../../../../lib/people/store";
import my from "../../../my/my.module.css";
import { PersonDots } from "../PersonDots";
import { ScreenBackdrop } from "../../../../../components/screen-backdrop";
import styles from "./level.module.css";

export const LEVEL_TITLE = "말해도 되는 범위";

/*
 * 공개 범위 단계 화면(/plan/people/<번호>/level) — 참고 앱 실측(명세 10 §12-4 · 캡처 12-4-d · e, 값은 level.module.css).
 *   흰 바탕 위 가는 선 카드(색 · 단추 모양은 사람 탭의 새 모양 — scripts/rule-person-v2.test.ts): 제목 · 설명 · 단계 줄 넷(라디오 · 점 아이콘 · 이름 · 한 줄 · '자세히'). 줄을 누르면 곧바로 이 기기에 저장(setPersonLevel).
 *   '자세히' → 아래 시트: ‹ · 점 + 단계 이름 · › 로 단계를 넘겨 보고(양 끝에서는 못 누름) · 설명 · 예시 대화(상대 → 내 AI) · [이 단계로 고르기](저장하고 닫힘).
 *   시트 틀(막 · 손잡이 · 위 모서리)은 공용 아래 시트 값(components/talk-sheet.module.css)이고, 초점은 시트 안에서 돈다 · Esc · 막을 누르면 닫힌다.
 * 단계 뜻 · 문구는 lib/people/store.ts PERSON_LEVELS(우리 말 — 참고 앱 문구 원문은 쓰지 않는다). 규칙 시험: scripts/person-profile.test.ts · 화면 규칙 ⑱
 */
/** 들어가는 동안 · 이 기기 목록을 읽기 전 — 진짜 화면과 같은 머리(← + 가운데 제목)만 먼저 그린다(route-loading 시험) */
export function PersonLevelLoading({ back = "/plan/people" }: { back?: string }) {
  return <main className={`${my.sub} ${styles.screen}`} data-tone="white" aria-busy="true" data-person-level="" data-screen-bg="white">
    <ScreenBackdrop />
    <header className={my.subHead}>
      <Link href={back} className={my.subBack} aria-label="프로필로 돌아가기"><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
      <h1 className={my.subTitle}>{LEVEL_TITLE}</h1>
    </header>
  </main>;
}

export default function PersonLevel({ id }: { id: string }) {
  const router = useRouter();
  const [person, setPerson] = useState<Person | null>(null);
  const [shown, setShown] = useState<Level | null>(null);
  useEffect(() => {
    const found = findPerson(window.localStorage, id);
    if (found) setPerson(found); else router.replace("/plan/people");
  }, [id, router]);
  const close = () => setShown(null);
  const ref = useDialogFocus<HTMLDivElement>(shown !== null, { onEscape: close });
  if (!person) return <PersonLevelLoading back={`/plan/people/${encodeURIComponent(id)}`} />;

  const back = `/plan/people/${encodeURIComponent(person.id)}`;
  const chosen = personLevel(person);
  const choose = (value: Level) => { const next = setPersonLevel(window.localStorage, person.id, value); if (next) setPerson(next); };
  const detail = shown === null ? null : PERSON_LEVELS[shown - 1];
  return <main className={`${my.sub} ${styles.screen}`} data-tone="white" data-person-level={person.id} data-screen-bg="white">
    <ScreenBackdrop />
    <header className={my.subHead}>
      <Link href={back} className={my.subBack} aria-label="프로필로 돌아가기" data-person-level-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
      <h1 className={my.subTitle}>{LEVEL_TITLE}</h1>
    </header>
    <div className={my.subBody}>
      <section className={styles.card} data-person-level-card="">
        <h2 className={styles.title}>범위 단계</h2>
        <p className={styles.desc}>AI가 {person.name}님과 이야기할 때 사장님에 대해 어디까지 말할지 정해요.</p>
        <div className={styles.rows} role="radiogroup" aria-label="범위 단계">
          {PERSON_LEVELS.map((level) => <div key={level.level} className={styles.row} role="radio" aria-checked={chosen === level.level} tabIndex={chosen === level.level ? 0 : -1}
            onClick={() => choose(level.level)} onKeyDown={(event) => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); choose(level.level); } }} data-person-level-row={level.level}>
            <span className={styles.radio} aria-hidden="true">{chosen === level.level && <Check strokeWidth={3} />}</span>
            <span className={styles.body}>
              <span className={styles.dotsCell}><PersonDots on={level.dots} size={10} /></span>
              <span className={styles.text}><span className={styles.name}>{level.name}</span><span className={styles.sub}>{level.line}</span></span>
            </span>
            <button type="button" className={styles.more} onClick={(event) => { event.stopPropagation(); setShown(level.level); }} data-person-level-more={level.level}>자세히</button>
          </div>)}
        </div>
      </section>
    </div>
    {detail && shown !== null && <>
      <button type="button" className={sheetStyles.scrim} aria-label="닫기" onClick={close} data-person-level-scrim="" />
      <div ref={ref} className={sheetStyles.sheet} role="dialog" aria-modal="true" aria-label={detail.name} data-person-level-sheet="">
        <span className={sheetStyles.handle} aria-hidden="true" />
        <div className={styles.sheetHead}>
          <button type="button" className={styles.step} aria-label="앞 단계" disabled={shown <= 1} onClick={() => setShown((shown - 1) as Level)} data-person-level-prev=""><ChevronLeft strokeWidth={2.4} aria-hidden="true" /></button>
          <h2 className={styles.sheetTitle}><PersonDots on={detail.dots} size={12} />{detail.name}</h2>
          <button type="button" className={styles.step} aria-label="다음 단계" disabled={shown >= 4} onClick={() => setShown((shown + 1) as Level)} data-person-level-next=""><ChevronRight strokeWidth={2.4} aria-hidden="true" /></button>
        </div>
        <p className={styles.sheetDesc}>{detail.detail}</p>
        <p className={styles.exampleLabel}>이렇게 말해요</p>
        <div className={styles.examples} data-person-level-examples="">
          {detail.examples.map((line, index) => <div key={index} className={styles.say} data-side={line.side}>
            {line.side === "them" && <span className={styles.mini} aria-hidden="true">{person.name.slice(0, 1)}</span>}
            <p className={styles.bubble} data-side={line.side} aria-label={`${line.side === "them" ? `${person.name}님` : "AI"}: ${line.text}`}>{line.text}</p>
            {line.side === "mine" && <span className={styles.mini} aria-hidden="true"><img src="/today-startup-mark-2026-128.webp" alt="" width={22} height={22} /></span>}
          </div>)}
        </div>
        <button type="button" className={styles.pick} onClick={() => { choose(shown); setShown(null); }} data-person-level-pick="">이 단계로 고르기</button>
      </div>
    </>}
  </main>;
}
