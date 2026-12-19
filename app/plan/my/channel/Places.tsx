"use client";

import { useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { AppButton } from "../../../../components/app-button";
import { TalkSheet } from "../../../../components/talk-sheet";
import { cleanPlaces, FIT_KEYS, fitPost, POST_PLACES, sumFits, sumKeys, type Fit, type Place } from "../../../../lib/channel/places";
import { photoRatio, type ChannelPost } from "../../../../lib/channel/posts";
import { liveVersion, placeShape, sourceMark } from "../../../../lib/channel/versions";
import type { translator } from "../../../../lib/i18n";
import styles from "./channel.module.css";

/*
 * 올릴 곳 — 글 하나를 여러 곳에 맞춘다. 곳 · 규격 · 맞는지 보는 계산은 모두 lib/channel/places.ts 의 표에서 온다(이 화면은 그리기만 한다).
 * 글 화면에는 고른 곳만 한 줄 + 요약(고칠 곳은 곳마다 한 줄 · 나머지는 수로만 — sumFits · sumKeys)만 보인다. 곳 열두 개를 늘어놓지 않는다.
 * 고르기는 [바꾸기] 아래 시트에서: 누르면 바로 고른다(저장 단계 없음). 시트의 줄마다 그대로 맞는지 / 무엇을 고쳐야 하는지 / 규격을 못 찾아 말하지 않는지.
 * 맞는지는 곳마다 그 곳에 나가는 글로 잰다 — 지금 본문에서 맞춰 쓴 글이 있으면 그 글, 없으면 쓴 글 그대로(lib/channel/versions.ts liveVersion · placeShape). 시트를 닫으면 onDone 으로 알린다(글 화면이 그때 곳마다 맞춰 쓴다).
 * 지금 앱이 대신 올리는 곳만, 그 올리기가 이 화면에 열려 있을 때만(live) '여기서 올려요' 묶음에 든다(규칙 시험 scripts/rule-channel-places.test.ts).
 */
type Say = ReturnType<typeof translator>;
// '그대로 맞아요'는 우리가 대신 올리는 곳(ours — 우리 서버가 같은 한도로 받는다)에만. 손으로 올리는 곳은 그 곳이 세는 법을 다 알 수 없어 '알려진 규격 안'이라고만 말한다
export const fitLine = (say: Say, fit: Fit, ours: boolean) => (fit.state === "fit" ? say(ours ? "channel.fit.ok" : "channel.fit.okByHand") : fit.state === "text" ? say("channel.fit.text") : fit.state === "count" ? say("channel.fit.count") : fit.state === "unknown" ? say("channel.fit.unknown") : fit.issues.map((issue) => say(FIT_KEYS[issue.code], { n: issue.n })).join(" · "));

export function PlacePick({ say, post, caption, footer, live, change, onDone }: { say: Say; post: ChannelPost; caption: string; footer: string; live: boolean; change: (update: (post: ChannelPost) => ChannelPost) => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const picked = cleanPlaces(post.places);
  const base = { title: post.title, caption, photos: post.photos.length, ratio: photoRatio(post.ratio).ratio };
  const close = () => { setOpen(false); onDone(); };
  const toggle = (id: string) => change((before) => {
    const now = cleanPlaces(before.places), next = now.includes(id) ? now.filter((item) => item !== id) : [...now, id];
    // 한 곳은 늘 남는다
    return next.length ? { ...before, places: cleanPlaces(next) } : before;
  });
  const mark = sourceMark({ title: post.title, body: post.body, tags: post.tags, footer });
  const rows = POST_PLACES.map((place) => ({ place, fit: fitPost(place.post, placeShape(place, base, liveVersion(post.versions, place.id, mark), footer)) }));
  const mine = rows.filter((row) => picked.includes(row.place.id)), sum = sumFits(mine);
  const rest = sumKeys(sum).map((item) => say(item.key, { n: item.n ?? 0 })).join(" · ");
  // 올리는 법 — 시트에서 곳을 이 말로 묶는다(곳마다 꼬리표를 달지 않는다)
  const how = (place: Place) => say(place.ready.post && live ? "channel.place.here" : "channel.place.byHand");
  const groups = [...new Set(rows.map((row) => how(row.place)))].map((label) => ({ label, rows: rows.filter((row) => how(row.place) === label) }));
  return <section className={styles.field} data-channel-places="">
    <div className={styles.pickHead}>
      <span className={styles.fieldLabel}>{say("channel.places.label")}</span>
      <button type="button" className={styles.pickChange} aria-haspopup="dialog" onClick={() => setOpen(true)} data-channel-places-open="">{say("channel.places.change")}<ChevronRight size={16} aria-hidden="true" /></button>
    </div>
    <ul className={styles.pickedLine} aria-label={say("channel.places.label")} data-channel-picked="">
      {mine.map(({ place }) => <li key={place.id} className={styles.kind}>{place.name}</li>)}
    </ul>
    <div className={styles.sum} data-channel-sum="">
      {sum.fix.map(({ place, fit }) => <p key={place.id} className={styles.sumFix} data-channel-fit={place.id} data-fit={fit.state}><b>{place.name}</b> · {fitLine(say, fit, place.ready.post)}</p>)}
      {rest ? <p className={styles.note} data-channel-sum-rest="">{rest}</p> : null}
    </div>
    <TalkSheet name="channel-places" title={say("channel.places.sheet")} open={open} onClose={close}>
      <div className={styles.sheetBody}>
        <p className={styles.note}>{say("channel.places.note")}</p>
        {groups.map((group) => <div key={group.label} className={styles.field}>
          <span className={styles.fieldLabel}>{group.label}</span>
          <ul className={styles.places}>
            {group.rows.map(({ place, fit }) => {
              const on = picked.includes(place.id);
              return <li key={place.id}>
                <button type="button" role="checkbox" aria-checked={on} className={styles.pickRow} onClick={() => toggle(place.id)} data-channel-place={place.id}>
                  <span className={styles.rowText}>
                    <b className={styles.placeName}>{place.name}</b>
                    {on ? <span className={styles.placeLine} data-fit={fit.state}>{fitLine(say, fit, place.ready.post)}</span> : null}
                  </span>
                  <span className={styles.box} data-on={on} aria-hidden="true">{on ? <Check size={16} strokeWidth={3} /> : null}</span>
                </button>
              </li>;
            })}
          </ul>
        </div>)}
        <div className={styles.sheetFoot}>
          <AppButton variant="primary" size="large" className={styles.wide} onClick={close} data-channel-places-done="">{say("channel.places.done", { n: picked.length })}</AppButton>
        </div>
      </div>
    </TalkSheet>
  </section>;
}
