"use client";

import { useEffect, useRef, useState } from "react";
import sheetStyles from "../../../../components/talk-sheet.module.css";
import { restVars } from "../../../../lib/talk/cards-rest-vars";
import { PEOPLE_GROUPS, PERSON_NAME_MAX, PERSON_NOTE_MAX, PERSON_RELATION_MAX, type PeopleGroupId, type Person } from "../../../../lib/people/store";
import styles from "./profile.module.css";
import { useBackLayer } from "../../../../lib/client/back-stack";

/*
 * 사람 프로필의 고치는 시트 — 이름 바꾸기(⋯ 메뉴) · 나와의 관계(줄 ①) · 연락처 그룹(줄 ③) · AI 당부(줄 ④) · 차단 확인 · 연락처 삭제 확인(⋯ 메뉴).
 *   삭제 확인은 차단 확인과 같은 틀(2026-12-07 사이트 점검 B-39: 묻지 않고 바로 지웠다 — 당부 · 공개 범위까지 함께 사라진다). 규칙 시험: scripts/site-check-tabs.test.ts
 * 구현(실측) — 명세 10 §12-16: 이름 바꾸기 시트(제목 18 · 칸 #F7F7F7 48 r16 · 키보드 바로 · 오른쪽 아래 '취소' 글 + '저장' 검정 알약 70×48),
 *   당부 = 큰 여러 줄 상자(#EFEFEF r20 283 · 자리글 18 #A7A7A7), 연락처 그룹 = 머리 줄 제목 17 + 오른쪽 '완료' 파랑 #4797EF.
 *   그룹 칩은 구현(앱 코드) 23 C-11(우리 묶음은 고정 둘). 관계 · 차단 확인은 구현(대입) — 이름 바꾸기 시트 틀(차단 알약만 위험 색 #F96E6E).
 *   값은 lib/talk/cards-rest-values.json person.
 * 시트 안에서 초점이 돈다 · Esc · 막을 누르면 닫힌다. 저장은 이 기기(lib/people/store.ts updatePerson).
 */
export type PersonEditWhat = "name" | "relation" | "group" | "note" | "block" | "remove";
const TITLE: Record<PersonEditWhat, string> = { name: "이름 바꾸기", relation: "나와의 관계", group: "연락처 그룹", note: "AI에게 당부", block: "차단할까요?", remove: "연락처를 지울까요?" };
const HINT: Record<Exclude<PersonEditWhat, "group" | "block" | "remove">, string> = { name: "이름", relation: "예: 거래처 사장님", note: "예: 이분께는 존댓말로, 오후에만 연락해 줘" };

export function PersonEdit({ person, what, onSave, onClose }: { person: Person; what: PersonEditWhat; onSave(patch: { name?: string; relation?: string; note?: string; group?: PeopleGroupId; blocked?: boolean; remove?: true }): void; onClose(): void }) {
  const ref = useRef<HTMLFormElement>(null);
  const [text, setText] = useState(what === "name" ? person.name : what === "relation" ? person.relation ?? "" : what === "note" ? person.note ?? "" : "");
  const [group, setGroup] = useState<PeopleGroupId>(person.group);
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(true, onClose);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input, textarea, [role=radio][aria-checked=true], [data-person-edit-save]")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab" || !ref.current) return;
      const all = [...ref.current.querySelectorAll<HTMLElement>("input, textarea, button:not([disabled]), [role=radio][tabindex='0']")];
      if (!all.length) return;
      const first = all[0], last = all[all.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  const max = what === "name" ? PERSON_NAME_MAX : what === "relation" ? PERSON_RELATION_MAX : PERSON_NOTE_MAX;
  const ok = what !== "name" || text.trim().length > 0;
  const save = () => { if (!ok) return; onSave(what === "group" ? { group } : what === "block" ? { blocked: true } : what === "remove" ? { remove: true } : { [what]: text }); };
  const head = what === "group"
    ? <div className={styles.editHead}><h2 className={styles.editGroupTitle}>{TITLE.group}</h2><button type="submit" className={styles.editDone} data-person-edit-save="">완료</button></div>
    : <h2 className={styles.editTitle}>{TITLE[what]}</h2>;
  return <>
    <button type="button" className={sheetStyles.scrim} aria-label="닫기" onClick={onClose} data-person-edit-scrim="" />
    <form ref={ref} className={sheetStyles.sheet} role="dialog" aria-modal="true" aria-label={TITLE[what]} style={restVars("person")} onSubmit={(event) => { event.preventDefault(); save(); }} data-person-edit={what}>
      <span className={sheetStyles.handle} aria-hidden="true" />
      {head}
      {what === "block"
        ? <p className={styles.editLine}>{person.name}님을 차단하면 AI가 {person.name}님 일을 맡지 않아요. 언제든 풀 수 있어요.</p>
        : what === "remove"
        ? <p className={styles.editLine} data-person-remove-line="">{person.name}님과 관계 · 공개 범위 · AI 당부가 이 기기에서 함께 지워져요. 되돌릴 수 없어요.</p>
        : what === "group"
        ? <div className={styles.editChips} role="radiogroup" aria-label={TITLE.group}>
          {PEOPLE_GROUPS.map((item) => <button key={item.id} type="button" className={styles.editChip} role="radio" aria-checked={group === item.id} onClick={() => setGroup(item.id)} data-person-edit-group={item.id}>{item.label}</button>)}
        </div>
        : what === "note"
          ? <textarea className={`${styles.editInput} ${styles.editNote}`} value={text} maxLength={max} onChange={(event) => setText(event.target.value)} placeholder={HINT.note} aria-label={TITLE.note} data-person-edit-input="" />
          : <input className={styles.editInput} value={text} maxLength={max} onChange={(event) => setText(event.target.value)} placeholder={HINT[what]} aria-label={TITLE[what]} autoComplete="off" data-person-edit-input="" />}
      {what !== "group" && <div className={styles.editActions}>
        <button type="button" className={styles.editCancel} onClick={onClose} data-person-edit-cancel="">취소</button>
        <button type="submit" className={what === "block" || what === "remove" ? `${styles.editSave} ${styles.editDanger}` : styles.editSave} disabled={!ok} data-person-edit-save="">{what === "block" ? "차단" : what === "remove" ? "삭제" : "저장"}</button>
      </div>}
    </form>
  </>;
}
