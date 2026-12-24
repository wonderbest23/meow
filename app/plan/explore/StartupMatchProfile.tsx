"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { useT } from "../../../lib/i18n/client";
import {
  MATCH_AGE_MAX, MATCH_AGE_MIN, MATCH_ENTITIES, MATCH_INDUSTRIES, MATCH_REGIONS, MATCH_STAGES, MATCH_TRAITS, parseStartupProfile,
  type MatchTrait, type StartupProfile,
} from "../../../lib/startup-info/match";
import styles from "./startup-info.module.css";

/*
 * '내게 맞추기'(FitSheet) 안의 칸 — 손님이 직접 고른다(모두 고르지 않아도 된다). 저장 · 지우기는 부르는 쪽(use-taste.ts)이 이 기기(localStorage)에만 한다.
 * 고르는 순간 바로(2026-12-18 사장님 "클릭 한 번으로") — 칸 · 알약 · 맞는 나이를 넣을 때마다 commit 이 부르는 쪽에 넘긴다(저장 단추 없음 · 칸은 닫지 않는다).
 *   나이는 쓰는 중(예: 34 를 치다 3)이면 나이만 빼고 넘긴다 — 다른 칸 고르기는 늘 바로 적용.
 * 이 화면은 아무것도 보내지 않는다 — 서버 · 바깥 서비스로 가는 길이 없다(규칙 시험: scripts/rule-startup-match.test.ts 2).
 * 모양(2026-12-25): 가는 줄로 나눈 한 줄에 하나 — 왼쪽 물음, 오른쪽 고른 것. 업종은 세 화면의 순서를 정하는 칸이라 앞에 둔다.
 *   나이 · 사업자 형태 · 소상공인 셋은 [더 자세히](aria-expanded) 뒤 — 셋 가운데 값이 있으면 열린 채로 시작(2026-12-19 화면이 칸으로 가득 차지 않게).
 */
type T = ReturnType<typeof useT>;
type SelectId = "stage" | "region" | "industry" | "entity" | "small";
type Draft = { stage: string; region: string; age: string; industry: string; entity: string; small: string; traits: MatchTrait[] };

const toDraft = (profile: StartupProfile): Draft => ({
  stage: profile.stage ?? "", region: profile.region ?? "", age: profile.age === undefined ? "" : String(profile.age), industry: profile.industry ?? "", entity: profile.entity ?? "", small: profile.small ?? "", traits: profile.traits ?? [],
});
/** '더 자세히' 뒤에 두는 칸 */
const MORE_FIELDS = ["age", "entity", "small"] as const;
const fromDraft = (draft: Draft): StartupProfile => parseStartupProfile({ ...draft, age: draft.age.trim() ? Number(draft.age) : undefined });

export default function StartupMatchProfile({ profile, onChange, onClear, onClose, t }: { profile: StartupProfile; onChange: (profile: StartupProfile) => void; /** 본 것까지 함께 지운다 */ onClear: () => void; onClose: () => void; t: T }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(profile));
  const [more, setMore] = useState(() => MORE_FIELDS.some((id) => profile[id] !== undefined));
  const commit = (next: Draft) => {
    setDraft(next);
    const age = next.age.trim();
    const ageOk = !age || (Number(age) >= MATCH_AGE_MIN && Number(age) <= MATCH_AGE_MAX);
    onChange(fromDraft(ageOk ? next : { ...next, age: "" }));
  };
  const options: Record<SelectId, ReadonlyArray<{ value: string; text: string }>> = {
    stage: MATCH_STAGES.map((id) => ({ value: id, text: t(`explore.startup.match.stage.${id}`) })),
    region: MATCH_REGIONS.map((region) => ({ value: region, text: region })),
    industry: MATCH_INDUSTRIES.map((id) => ({ value: id, text: t(`explore.startup.match.industry.${id}`) })),
    entity: MATCH_ENTITIES.map((id) => ({ value: id, text: t(`explore.startup.match.entity.${id}`) })),
    small: (["yes", "no"] as const).map((id) => ({ value: id, text: t(`explore.startup.match.small.${id}`) })),
  };
  const select = (id: SelectId) => {
    const now = options[id].find((option) => option.value === draft[id]);
    return <label key={id} className={styles.profileField} data-startup-profile-field={id}>
      <span className={styles.profileLabel}>{t(`explore.startup.match.field.${id}`)}</span>
      <span className={styles.controlWrap}>
        <select className={styles.control} data-on={now ? "" : undefined} value={now ? draft[id] : ""} onChange={(event) => commit({ ...draft, [id]: event.target.value })}>
          <option value="">{t("explore.startup.match.any")}</option>
          {options[id].map((option) => <option key={option.value} value={option.value}>{option.text}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>;
  };
  const toggle = (trait: MatchTrait) => commit({ ...draft, traits: draft.traits.includes(trait) ? draft.traits.filter((item) => item !== trait) : [...draft.traits, trait] });

  return <div className={styles.profile} data-startup-profile="">
    <div className={styles.profileGrid}>
      {select("stage")}
      {select("region")}
      {select("industry")}
    </div>
    <div className={styles.traits} role="group" aria-label={t("explore.startup.match.field.traits")}>
      <span className={styles.profileLabel} aria-hidden="true">{t("explore.startup.match.field.traits")}</span>
      <div className={styles.traitRow}>
        {MATCH_TRAITS.map((trait) => <button key={trait} type="button" className={styles.trait} aria-pressed={draft.traits.includes(trait)} onClick={() => toggle(trait)} data-startup-trait={trait}>{t(`explore.startup.match.trait.${trait}`)}</button>)}
      </div>
    </div>
    <button type="button" className={styles.profileMore} aria-expanded={more} onClick={() => setMore(!more)} data-startup-profile-more="">{t("explore.startup.match.more")}<ChevronDown aria-hidden="true" /></button>
    {more ? <div className={styles.profileGrid} data-startup-profile-extra="">
      <label className={styles.profileField} data-startup-profile-field="age">
        <span className={styles.profileLabel}>{t("explore.startup.match.field.age")}</span>
        <input className={styles.control} type="number" inputMode="numeric" min={MATCH_AGE_MIN} max={MATCH_AGE_MAX} placeholder={t("explore.startup.match.agePlaceholder")} value={draft.age} onChange={(event) => commit({ ...draft, age: event.target.value.replace(/\D/g, "").slice(0, 3) })} />
      </label>
      {select("entity")}
      {select("small")}
    </div> : null}
    <p className={styles.profileNote}>{t("explore.startup.match.local")}</p>
    <div className={styles.profileActions}>
      <button type="button" className={styles.profileAction} onClick={() => { setDraft(toDraft({})); onClear(); }} data-startup-profile-clear="">{t("explore.startup.match.clear")}</button>
      <button type="button" className={styles.profileAction} data-primary="" onClick={onClose} data-startup-profile-close="">{t("explore.startup.match.close")}</button>
    </div>
  </div>;
}
