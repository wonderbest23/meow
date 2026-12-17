"use client";

import { useState, type FormEvent } from "react";
import type { ScreenButton, ScreenSection, Values } from "../../../lib/system-actions/core";
import styles from "./my.module.css";
import panel from "./action-panel.module.css";

/*
 * 서버가 보낸 화면(묶음 → 줄)을 그리기만 하는 부품 — 참고 앱처럼 단추는 '동작 이름 + 값'을 보내고 서버가 바뀐 화면을 돌려준다(lib/system-actions/core.ts).
 * 모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json · 규칙 시험 scripts/rule-sub-v2-rest-my.test.ts): 알림 화면과 같은 묶음 이름(13 굵게) + 선으로 나눈 줄(64 · 제목 16 · 값 13 회색) · 파란 글 알약 단추 · 스위치 52×32 는 그대로.
 *   예전 모양은 내 설정 실측 부품(묶음 이름 14 회색 + 흰 카드 r20 + 줄 53).
 * 값을 받는 단추는 그 줄 아래에 칸을 펼친다(입력 16px 이상 — 아이폰 확대 방지). 결과는 아래 한 줄(role=status), 실패는 빨간 글.
 * 이 파일은 여러 묶음 PR 에 같은 내용으로 들어간다.
 */
type Reply = { screen?: ScreenSection[]; result?: { ok: boolean; line: string; data?: Record<string, unknown> }; error?: { message: string } };

/** 그림 칸 — 긴 쪽 1024px · JPEG 0.8 로 줄여 data URL 하나로 보낸다(원본 파일은 보내지 않는다) */
async function shrinkImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}

export function ActionPanel({ endpoint, initial, id, onEffect }: { endpoint: string; initial: ScreenSection[]; id: string; /** 동작 결과에 붙은 브라우저 일(복사 · 공유 · 이동)을 할 곳 — 없으면 화면만 바꾼다 */ onEffect?(data: Record<string, unknown> | undefined): void }) {
  const [screen, setScreen] = useState(initial);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; line: string; data?: Record<string, unknown> } | null>(null);

  const send = async (action: string, params: Values) => {
    if (busy) return;
    setBusy(true); setNote(null);
    const reply = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, params }) })
      .then(async (res) => (await res.json().catch(() => ({}))) as Reply).catch(() => ({}) as Reply);
    if (reply.screen) setScreen(reply.screen);
    setNote(reply.result ?? { ok: false, line: reply.error?.message ?? "지금은 하지 못했어요. 잠시 후 다시 눌러 주세요." });
    if (reply.result?.ok) { setOpen(null); onEffect?.(reply.result.data); }
    setBusy(false);
  };
  const press = (key: string, button: ScreenButton) => {
    if (button.fields?.length) { setOpen(open === key ? null : key); return; }
    if (button.confirm && !window.confirm(button.confirm)) return;
    void send(button.action, button.params ?? {});
  };
  const submit = (button: ScreenButton) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values: Values = { ...(button.params ?? {}) };
    for (const field of button.fields ?? []) {
      if (field.type === "image") {
        const files = form.getAll(field.name).filter((file): file is File => file instanceof File && file.size > 0).slice(0, 3);
        if (files.length) values[field.name] = await Promise.all(files.map(shrinkImage));
        continue;
      }
      const raw = String(form.get(field.name) ?? "").trim();
      if (raw) values[field.name] = field.type === "number" ? Number(raw) : raw;
    }
    if (button.confirm && !window.confirm(button.confirm)) return;
    void send(button.action, values);
  };
  const buttons = (key: string, list: ScreenButton[] | undefined) => list?.length ? <div className={panel.buttons}>
    {list.map((button, index) => {
      const bkey = `${key}:${index}`;
      return <div key={bkey} className={panel.buttonWrap}>
        <button type="button" className={panel.button} data-danger={button.danger ? "" : undefined} aria-expanded={button.fields?.length ? open === bkey : undefined} disabled={busy} data-action={button.action} onClick={() => press(bkey, button)}>{button.label}</button>
        {open === bkey ? <form className={panel.form} onSubmit={(event) => void submit(button)(event)} data-action-form={button.action}>
          {button.fields!.map((field) => <label key={field.name} className={panel.field}>
            <span>{field.label}</span>
            {field.type === "image" ? <input name={field.name} type="file" accept="image/*" multiple required={field.required} /> : <input name={field.name} type={field.type ?? "text"} required={field.required} maxLength={field.max ?? 200} defaultValue={field.value} inputMode={field.type === "tel" || field.type === "number" ? "numeric" : undefined} autoComplete="off" />}
          </label>)}
          <button type="submit" className={panel.submit} disabled={busy}>{button.label}</button>
        </form> : null}
      </div>;
    })}
  </div> : null;

  return <div className={`${panel.panel} ${styles.v2}`} data-action-panel={id} aria-busy={busy || undefined}>
    {screen.map((section) => <section key={section.id} className={styles.v2Group} data-action-section={section.id}>
      <h2 className={styles.v2GroupLabel}>{section.title}</h2>
      <div className={styles.v2List}>
        {section.rows.length ? section.rows.map((row) => <div key={row.id} className={panel.row} data-action-row={row.id}>
          <div className={panel.rowHead}>
            <span className={panel.text}><span className={styles.v2Title}>{row.label}</span>{row.value ? <span className={panel.value}>{row.value}</span> : null}</span>
            {row.toggle ? <input type="checkbox" role="switch" className={styles.switch} aria-label={row.label} checked={row.toggle.on} disabled={busy} onChange={(event) => void send(row.toggle!.action, { ...row.toggle!.params, [row.toggle!.key]: event.target.checked })} /> : null}
          </div>
          {row.note ? <p className={panel.note}>{row.note}</p> : null}
          {buttons(`${section.id}/${row.id}`, row.buttons)}
        </div>) : <p className={panel.empty}>{section.empty ?? "아직 없어요."}</p>}
      </div>
      {buttons(section.id, section.buttons)}
    </section>)}
    {note ? <div className={panel.status} role="status" data-failed={note.ok ? undefined : ""}>
      <p>{note.line}</p>
      {note.data && typeof note.data.show === "string" ? <pre className={panel.show}>{note.data.show}</pre> : null}
    </div> : null}
  </div>;
}
