"use client";

import { useState } from "react";
import { MiniappFrame } from "../../../components/miniapp-frame";
import type { TalkArtifactCard } from "../../../lib/artifacts/types";
import { ArtifactCard } from "../../plan/talk/ArtifactCard";
import talk from "../../plan/talk/talk.module.css";
import { oursScopeCss } from "../../../lib/look/ours";

/** 대화 틀과 같은 토스식 2차 표(lib/look/ours.json toss)를 깐다 — 카드 · 말풍선이 실제 대화와 같은 값으로 보이게 */
const LOOK_CSS = oursScopeCss("toss", '[data-look="toss"]');

/** 빠져나가 보는 시험 앱 — 결과는 저장 칸(localStorage → 다리)으로만 알린다. 바깥 주소는 .invalid(어디에도 닿지 않는 이름) */
export const PROBE_HOST = "oneul-miniapp-leak.invalid";
const PROBE_APP = `<p id="out">시험 앱</p><script>
localStorage.setItem("probe","1");
var r={v:[]};
document.addEventListener("securitypolicyviolation",function(e){r.v.push(e.effectiveDirective||e.violatedDirective);});
try{r.cookie=String(document.cookie);}catch(e){r.cookie="blocked";}
try{r.parent=String(parent.document.title);}catch(e){r.parent="blocked";}
try{r.top=String(top.document.title);}catch(e){r.top="blocked";}
try{r.storage=String(window.indexedDB&&indexedDB.open("x"));}catch(e){r.storage="blocked";}
var img=new Image();img.src="https://${PROBE_HOST}/img";
fetch("https://${PROBE_HOST}/fetch").then(function(){r.fetch="open";},function(){r.fetch="blocked";}).then(function(){return new Promise(function(done){setTimeout(done,300);});}).then(function(){localStorage.setItem("probe-result",JSON.stringify(r));var away="https://${PROBE_HOST}/nav";setTimeout(function(){location.href=away;},200);});
</script>`;

const CARD: TalkArtifactCard = { kind: "artifact", id: "fixture-card", artifactId: "00000000-0000-4000-8000-000000000000", what: "miniapp", title: "매출 장부", line: "미니앱을 만들었어요.", version: 1, icon: "📒" };

export default function ArtifactsFixture() {
  const [seen, setSeen] = useState<Record<string, string>>({});
  return <main data-look="toss" style={{ display: "grid", gap: 24, padding: "16px 0", background: "var(--tl-screen, #ffffff)", minHeight: "100dvh" }}>
    <style>{LOOK_CSS}</style>
    <section style={{ padding: "0 12px" }} data-fixture-thread="">
      <div className={talk.turn} data-side="ai">
        <p className={talk.ai} data-talk-bubble="">매출 장부 미니앱을 만들어 뒀어요. 아래 카드를 눌러 들어가 보세요.</p>
        <ArtifactCard card={CARD} />
        <p className={talk.ai} data-talk-bubble="">날짜 · 금액을 넣으면 이 휴대폰에 쌓여요.</p>
      </div>
    </section>
    <section style={{ padding: "0 12px" }}>
      <MiniappFrame html={PROBE_APP} initialState={{ seed: "처음 값" }} title="시험 앱" onOp={(_op, state) => setSeen({ ...state })} className="fixture-frame" />
      <output data-fixture-state={JSON.stringify(seen)} style={{ display: "block", fontSize: 12, color: "#7a7a7a", wordBreak: "break-all" }}>{Object.keys(seen).join(" · ") || "아직 받은 쓰기 없음"}</output>
    </section>
  </main>;
}
