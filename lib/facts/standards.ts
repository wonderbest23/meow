import raw from "../../data/facts/standards.json";
import type { Watch } from "./watch";

/*
 * 어느 가게나 지킬 것 — 공식 조문을 읽고 확인한 줄만(표 data/facts/standards.json 한 곳).
 * 2026-12-27 사장님: "애초에 맨 위에 공통 기준을 사업이라는 메커니즘으로 … 내가 세세하게 수정해 주는 게 아니라". 예시 46개를 만들며 근무표에 쉬는 시간이, 광고 문자에 무료 수신 거부가 그때그때 빠졌다.
 *   어느 일에 붙는지는 data/talk/common-base.json 의 must(lib/talk/common-base.ts). 여기는 글과 근거만.
 *   날마다 공식 글을 다시 읽어 견주고(scripts/facts-watch.mts) 구절이 없어지면 알린다 — 줄은 저절로 숨지 않는다(운영 서버는 이 표를 다시 읽지 않는다). 알림을 받으면 사람이 표를 고친다. held 는 숨길 줄을 넘겨받는 자리.
 * 규칙 시험: scripts/rule-common-base.test.ts
 */
export type Standard = {
  id: string; name: string;
  /** 손님에게 그대로 보여도 되는 한 줄 */ say: string;
  /** 글에 이 가운데 하나가 있으면 이미 적힌 것으로 본다 */ covered: string[];
  /** 근거 조문 */ law: string; watch: Watch[]; checked: string;
  /** 이 줄이 끝나는 날 — 그 뒤에는 쓰지 않는다 */ through?: string;
  /** 손님 말에 이 가운데 하나가 있을 때만 — 휴무 안내문에 환불 규정이 따라오지 않게 */ when?: string[];
  /** 어떤 경우에만 맞는 줄인가 — 계약서 읽기에는 상가 · 납품 · 가맹 계약이 다 온다. 그 경우인지는 AI 가 뜻으로 보고 고른다. 코드가 문서 끝에 붙이는 줄에서는 뺀다(lib/talk/common-base.ts) */ only?: string;
};
export const STANDARDS: readonly Standard[] = (raw as unknown as { rows: Standard[] }).rows;
/** 숨김 판정에 쓰는 이름 — 혜택 표의 줄 이름과 섞이지 않게 */
export const standardKey = (id: string) => `standard:${id}`;
const shown = (row: Standard, today: string) => !row.through || today <= row.through;

const plain = (text: string) => text.replace(/\s+/g, "");
/** 이름 차례대로 · 끝난 줄과 공식 글이 바뀐 줄(held), 이번 부탁(said)에 닿지 않는 줄(when)은 빼고 */
export function standardsFor(ids: readonly string[], today: string, held: ReadonlySet<string> | undefined, said: readonly string[]): Standard[] {
  const words = plain(said.join(" "));
  return ids.flatMap((id) => STANDARDS.filter((row) => row.id === id && shown(row, today) && !held?.has(standardKey(id)) && (!row.when || row.when.some((word) => words.includes(word)))));
}
/** 날마다 다시 읽을 줄 */
export const standardWatch = (today: string) => STANDARDS.filter((row) => shown(row, today)).flatMap((row) => row.watch.map((watch) => ({ id: standardKey(row.id), label: `어느 가게나 지킬 것 — ${row.name}`, watch })));
/** 글에 이미 적혀 있는가 */
export const standardCovered = (row: Standard, text: string) => { const all = plain(text); return row.covered.some((word) => all.includes(plain(word))); };
