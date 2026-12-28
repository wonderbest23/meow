"use client";

import { Check, ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useT } from "../lib/i18n/client";
import styles from "./consent-list.module.css";
import { DocLink } from "./doc-sheet";

/*
 * 약관 동의 목록 — 동의를 받는 화면은 이 부품 하나를 쓴다(사장님 2026-12-28 "동의디자인은 이걸 참고해", 요즘IT 1174).
 *   읽는 순서 그대로 왼쪽에서 오른쪽: [필수/선택] 이름 › ……… (체크)
 *     · 필수/선택은 이름 앞에, 이름과 다른 색으로 — 뒤에 같은 색으로 붙이면 못 보고 지나간다
 *     · › 는 이름 바로 뒤(글 보기) · 체크는 오른쪽 끝(엄지가 닿는 자리)
 *     · 셋부터 '전체동의' 한 줄 — 둘까지는 두 번 누르는 것과 같아 줄만 는다. 선택이 섞였으면 섞였다고 적는다
 *   처음부터 체크해 두지 않는다. 꼭 읽어야 하는 설명(환불 제한 · 수집 항목)은 그 이름 아래에 그대로 보인다 — 접어 두지 않는다.
 * 순서 · 색 · 줄 수의 표는 lib/look/tidy.json(consent), 시험은 scripts/rule-consent-list.test.ts · scripts/ui-rules.d/tidy-screens.mjs.
 */
export type ConsentItem = {
  key: string;
  /** 항목 이름 — 문서 보기 단추의 읽기 이름에도 쓴다 */
  label: string;
  required?: boolean;
  /** › 를 누르면 여는 문서(웹은 새 창, 앱 안은 화면 위) */
  href?: string;
  /** 이름 아래 작은 설명 */
  note?: ReactNode;
  /** 줄 아래 펼치는 내용(단추 · 링크가 있는 요약) — 체크 줄(label) 밖에 둔다. 안에 두면 누를 때 체크가 같이 바뀐다 */
  detail?: ReactNode;
};

/** '전체동의' 줄은 항목이 이만큼일 때부터 */
export const CONSENT_ALL_FROM = 3;

/** "개인정보 수집·이용 동의" → ["개인정보 수집·이용 ", "동의"] — 마지막 낱말을 따로 떼어 ›와 묶는다(›만 다음 줄로 떨어지지 않게) */
function lastWordSplit(label: string): [string, string] {
  const at = label.lastIndexOf(" ");
  return at < 0 ? ["", label] : [label.slice(0, at + 1), label.slice(at + 1)];
}

export function ConsentList({ items, values, onChange, missing = false, className }: {
  items: ConsentItem[];
  values: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
  /** 동의하지 않고 다음 단추를 눌렀다 — 빈 필수 칸을 빨갛게, 맨 윗줄에 짧은 표시 */
  missing?: boolean;
  className?: string;
}) {
  const t = useT(), id = useId();
  const all = items.length > 0 && items.every((item) => values[item.key]);
  const lacking = (item: ConsentItem) => missing && item.required !== false && !values[item.key];
  const flag = items.some(lacking) ? <b className={styles.flag} role="alert">{t("consent.missing")}</b> : null;
  const many = items.length >= CONSENT_ALL_FROM, mixed = items.some((item) => item.required === false);
  const setAll = (checked: boolean) => onChange(Object.fromEntries(items.map((item) => [item.key, checked])));
  return <div className={`${styles.list} ${className ?? ""}`} data-consent-list="">
    {many ? <label className={`${styles.row} ${styles.all}`} data-consent-all="">
      <input type="checkbox" checked={all} aria-label={mixed ? `${t("consent.all")} ${t("consent.allWithOptional")}` : t("consent.all")} onChange={(event) => setAll(event.target.checked)} />
      <span className={styles.check} aria-hidden="true"><Check /></span>
      <span className={styles.text}><span><strong>{t("consent.all")}</strong>{mixed ? <> <small>{t("consent.allWithOptional")}</small></> : null}{flag ? <> {flag}</> : null}</span></span>
    </label> : flag}
    <ul>
      {items.map((item) => {
        const [head, tail] = lastWordSplit(item.label), mark = t(item.required === false ? "consent.optional" : "consent.required");
        return <li key={item.key}>
          <label className={styles.row} data-consent-row="" data-lacking={lacking(item) || undefined}>
            <input type="checkbox" checked={Boolean(values[item.key])} aria-label={`${mark} ${item.label}`} aria-describedby={item.note ? `${id}${item.key}` : undefined} aria-invalid={lacking(item) || undefined} onChange={(event) => onChange({ ...values, [item.key]: event.target.checked })} />
            <span className={styles.check} aria-hidden="true"><Check /></span>
            <em className={styles.mark} data-optional={item.required === false || undefined}>{mark}</em>
            <span className={styles.text}>
              {/* 웹은 새 창, 앱 안은 화면 위에 문서를 띄운다 — 앱에서 새 창은 앱 밖으로 나가 동의하던 화면을 잃었다. 줄(label) 안의 링크는 체크를 바꾸지 않는다 */}
              <span data-consent-name="">{head}<span className={styles.keep}>{tail}{item.href ? <DocLink className={styles.view} href={item.href} title={item.label} aria-label={t("consent.view", { name: item.label })}><ChevronRight /></DocLink> : null}</span></span>
              {item.note ? <small id={`${id}${item.key}`}>{item.note}</small> : null}
            </span>
          </label>
          {item.detail ?? null}
        </li>;
      })}
    </ul>
  </div>;
}
