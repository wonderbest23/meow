import assert from "node:assert/strict";
import { factsForPrompt, factsTable, lowestSite, oldFacts, pageDate, verifiedFacts, type LocalFacts } from "../lib/plan-builder/local-facts";
import { oldValueMentions, WHOLE_SYSTEM, withOldAges } from "../lib/plan-builder/whole-plan";

/*
 * 규칙 — 오래된 글에서 찾은 값은 계획서 어디에서도 지금 값처럼 보이지 않는다.
 * 왜(2026-12-26): 실제 AI 카페 계획서가 이웃 카페의 1,500원을 '가장 쌉니다'라고 말했는데 두 해 전 글의 값이었다. 조사한 AI 는 메모에 '약 2년 전 게시'라고 적었지만
 * 그 '2'가 인용 글에 없다고 메모를 통째로 지웠고, 코드는 검색 결과의 날짜('740 days ago')를 한 번도 읽지 못하고 있었다('2024-12-16' 꼴만 읽음).
 */
const now = new Date("2026-12-26T03:00:00Z"), DAY = 86_400_000, checkedOn = "2026-12-26";
const AREA = ["망원동", "마포구"];
type Row = { line: string; said: string; age?: unknown };
const find = (rows: Row[], extra: object = {}) => verifiedFacts(rows.flatMap(({ line, said, age }, at) => {
  const url = `https://shop${at}.example.com/`;
  return [{ type: "web_search_tool_result", content: [{ url, page_age: age ?? null }] }, { type: "text", text: `${line}\n`, citations: [{ type: "web_search_result_location", url, title: "", cited_text: said }] }];
}) as never, { now, area: AREA, ...extra });
const saved = (facts: LocalFacts["facts"]): LocalFacts => ({ checkedOn, area: "망원동", facts });
const KINDS = ["competitor", "site", "setup", "demand", "fee"] as const;
const rowOf = (facts: LocalFacts["facts"]) => factsTable(saved(facts), KINDS, "찾은 값").split("\n").filter(line => line.startsWith("|")).slice(2).join("\n");

// 1) 검색이 주는 날짜 꼴을 모두 읽는다 — 실제 기록 일곱 편(날짜 190여 개)은 모두 'N days ago'였다
for (const [raw, days] of [["740 days ago", 740], ["1 day ago", 1], ["a day ago", 1], ["3 weeks ago", 21], ["2 months ago", 61], ["2 years ago", 730], ["5 hours ago", 0], ["December 16, 2024", 740], ["Dec 16, 2024", 740], ["2024-12-16", 740], ["2024-12-16T09:00:00Z", 740], ["1,207 days ago", 1207]] as const) {
  const date = pageDate(raw, now);
  assert.ok(date && Math.abs((now.getTime() - date.getTime()) / DAY - days) <= 2, `${raw} → ${date?.toISOString()}`);
}
assert.equal(pageDate("March 1, 2024", now)?.toISOString().slice(0, 7), "2024-03", "컴퓨터의 시간대에 따라 앞달로 밀리지 않는다");
assert.equal(pageDate("December 2024", now)?.toISOString().slice(0, 7), "2024-12");
for (const raw of [null, undefined, "", "recently", "12", "2031-01-01", "ago", 740, "Updated 3 times"]) assert.equal(pageDate(raw, now), null, `모르는 날짜: ${String(raw)}`);

// 2) 한 해가 넘은 값은 표에도, 글 쓰는 AI 에게 주는 자료에도 몇 해 전 글인지 붙는다 — 종류 · 메모 · 동네를 아는지와 상관없이
const LINES: Array<[string, string, string]> = [
  ["비슷한 곳 | 커피오름 | 아메리카노 1,500원~", "망원동 커피오름 아메리카노 1,500원~", "우리 동네 가게"],
  ["비슷한 곳 | 커피오름 | 아메리카노 1,500원~", "커피오름 아메리카노 1,500원~", "동네를 모르는 가게"],
  ["비슷한 곳 | 커피오름 | 아메리카노 1,500원~", "부산 해운대구 커피오름 아메리카노 1,500원~", "다른 동네 가게"],
  ["시설 | 10평 카페 공사 | 1,500만 원", "10평 카페 인테리어 1,500만 원", "시설"],
  ["수수료 | 카드 수수료 | 0.4%", "카드 수수료는 0.4%", "수수료"],
];
const MEMOS = ["", " | 망원동, 약 2년 전 게시", " | 2024.12 글, 지역 모름", " | 역 앞", " | 게시일 모름"];
for (const [line, said, who] of LINES) for (const memo of MEMOS) for (const [age, years] of [["400 days ago", 1], ["740 days ago", 2], ["2 years ago", 2], ["1,000 days ago".replace(",", ""), 3]] as const) {
  const facts = find([{ line: `${line}${memo || " |"}`, said, age }]), where = `${who}${memo} · ${age}`, words = `약 ${years}년 전 글`;
  assert.equal(facts.length, 1, where);
  assert.equal(rowOf(facts).split(words).length, 2, `표에 한 번: ${where} → ${rowOf(facts)}`);
  assert.equal(factsForPrompt(saved(facts)).split(words).length, 2, `자료에 한 번: ${where} → ${factsForPrompt(saved(facts))}`);
  assert.doesNotMatch(rowOf(facts), /전 게시/, `같은 말을 두 번 하지 않는다: ${where}`);
}
// 3) 새 글에는 그런 말이 없고, 언제 글인지는 출처 옆에 적힌다. 날짜를 모르면 아무 날짜도 말하지 않는다
{
  const [line, said] = LINES[0], fresh = find([{ line: `${line} |`, said, age: "275 days ago" }]), unknown = find([{ line: `${line} |`, said }]);
  assert.match(rowOf(fresh), /\) 2026년 3월 \|$/); assert.doesNotMatch(rowOf(fresh) + factsForPrompt(saved(fresh)), /년 전/);
  assert.doesNotMatch(rowOf(unknown) + factsForPrompt(saved(unknown)), /년|날짜/);
}
// 4) 세 해 넘은 값은 쓰지 않고, 한 해 넘은 자리도 쓰지 않는다(그 자리는 이제 없다 — 결론의 '가장 싼 자리'가 되면 안 된다)
{
  const [line, said] = LINES[0], site = (age: string) => find([{ line: "자리 | 망원동 1층 10평 | 보증금 500만 원, 월세 50만 원 |", said: "망원동 1층 10평 보증금 500만 원 월세 50만 원", age }]);
  assert.equal(find([{ line: `${line} |`, said, age: "1207 days ago" }]).length, 0);
  assert.equal(site("45 days ago").length, 1);
  assert.equal(lowestSite(saved(site("791 days ago"))), null);
}
// 5) 근거에 없는 글 날짜 토막만 빠지고, 나머지 메모와 주의는 남는다
const memoOf = (memo: string, said: string, kind = "시설 | 커피 머신 | 300만 원", age?: string) => find([{ line: `${kind} | ${memo}`, said, age }])[0]?.note;
assert.equal(memoOf("망원동, 약 2년 전 게시", "망원동 커피오름 라떼 5,000원", "비슷한 곳 | 커피오름 | 라떼 5,000원", "740 days ago"), "망원동");
assert.equal(memoOf("2026.3 답변, 지역 모름", "커피 머신 300만 원"), "지역 모름, 글 날짜 확인 필요", "날짜를 코드가 모르면 확인하라고 남긴다");
assert.equal(memoOf("2026.3 답변, 지역 모름", "커피 머신 300만 원", undefined, "275 days ago"), "지역 모름");
// 조건이나 값을 말한 토막이 근거에 없으면, 주의하라는 말만 남긴다 — 남은 말이 없던 좋은 조건으로 읽히지 않게(2026-12-26 독립 대조)
for (const memo of ["24개월 약정, 설치비 무료", "2년 약정 시 · 무료", "설치비 30만 원 · 포함 아님", "부가세 40만 원, 별도", "설치비 무료, 24개월 약정", "2026.3까지, 무료 설치", "2026 상반기 한정 · 무료", "2년 전용 약정, 무료", "중고, 2019년식", "새것·보증 3년·설치비 별도"]) assert.equal(memoOf(memo, "커피 머신 300만 원"), "", memo);
assert.equal(memoOf("24개월 약정, 설치비 무료, 재고 모름", "커피 머신 300만 원"), "재고 모름");
assert.equal(memoOf("24개월 약정, 설치비 무료", "커피 머신 300만 원 24개월 약정"), "24개월 약정, 설치비 무료", "근거가 있으면 조건과 함께");
assert.equal(memoOf("약 2년 전 게시, 24개월 약정, 설치비 무료", "커피 머신 300만 원"), "글 날짜 확인 필요");
assert.equal(memoOf("약 2년 전 값, 새것", "커피 머신 300만 원 2년", undefined, "20 days ago"), "약 2년 전 값, 새것", "새 글이 옛 값이라고 말하면 그 말을 남긴다");
assert.equal(memoOf("새것(부가세 10%, 별도), 재고 모름", "커피 머신 300만 원"), "재고 모름", "괄호 안에서 자르지 않는다");
assert.equal(memoOf("할부 1,000원부터, 재고 모름", "커피 머신 300만 원"), "재고 모름");
assert.equal(memoOf("10평 기준", "10평 커피 머신 300만 원"), "10평 기준", "근거가 받치면 그대로");
assert.equal(memoOf("불친절, 3년 전", "커피 머신 300만 원"), "", "남의 가게를 깎는 메모는 통째로");
// 자리의 돈 말은 토막이 빠져도 남는다
assert.match(memoOf("전용 23㎡, 권리금 3,000만 원", "망원동 1층 10평 보증금 500만 원 월세 50만 원 권리금 협의", "자리 | 망원동 1층 10평 | 보증금 500만 원, 월세 50만 원") ?? "", /권리금 확인 필요/);

// 6) 글 쓰는 AI 는 그 말을 어떻게 쓸지 듣고, 본문이 그 가게를 말하면서 오래된 값이라는 말을 빠뜨리면 검토에 넘긴다
{
  assert.match(WHOLE_SYSTEM, /년 전 글'/);
  const old = oldFacts(saved(find([{ line: "비슷한 곳 | 커피오름 망원점 | 아메리카노 1,500원~ |", said: "망원동 커피오름 망원점 아메리카노 1,500원~", age: "740 days ago" }, { line: "비슷한 곳 | 달빛커피 | 아메리카노 3,500원 |", said: "망원동 달빛커피 아메리카노 3,500원", age: "30 days ago" }])));
  assert.deepEqual(old, [{ name: "커피오름 망원점", value: "아메리카노 1,500원~", age: "약 2년 전 글" }]);
  const quiet = "## 자리\n찾은 값으로는 커피오름 망원점이 1,500원부터로 가장 쌉니다. 달빛커피는 3,500원입니다.";
  const [problem, ...rest] = oldValueMentions({ "overview/problem": quiet, "strategy/price": "우리는 4,500원입니다." }, old);
  assert.equal(rest.length, 0); assert.equal(problem.key, "overview/problem");
  assert.equal(problem.issues.length, 1); assert.ok(quiet.includes(problem.issues[0].quote) && /커피오름/.test(problem.issues[0].quote)); assert.match(problem.issues[0].reason, /약 2년 전 글/);
  for (const said of ["커피오름 망원점은 2년 전 글에서 1,500원이었습니다.", "커피오름의 1,500원은 오래된 글의 값입니다.", "커피오름 망원점(약 2년 전 글)이 1,500원입니다."]) assert.deepEqual(oldValueMentions({ a: said }, old), [], said);
  assert.equal(oldValueMentions({ a: "커피오름은 1,500원입니다." }, old).length, 1, "줄여 부른 이름");
  // 이름의 첫 낱말이 흔한 말이어도, 다른 값을 말한 문장은 건드리지 않는다
  const setup = [{ name: "10평 카페 공사", value: "1,500만 원", age: "약 2년 전 글" }];
  assert.deepEqual(oldValueMentions({ a: "10평 자리에서 하루 51잔을 팝니다. 10평에 11,500만 원은 많습니다." }, setup), []);
  assert.equal(oldValueMentions({ a: "10평 공사는 1,500만 원입니다." }, setup).length, 1);
  assert.deepEqual(oldValueMentions({ a: "10평 자리 앞을 하루 1,500만 명이 지납니다." }, setup), []);
  // 같은 돈은 어떻게 적어도 같은 값이다
  for (const [value, said] of [["아메리카노 1,500원~", "1500원"], ["1,800,000원", "180만 원"], ["5만 원", "50,000원"], ["1억 2,000만 원", "1억 2천만 원"], ["1,000만~2,000만 원", "1,000만 원"], ["0.4%", "0.4%"]]) assert.equal(oldValueMentions({ a: `커피오름은 ${said}입니다.` }, [{ name: "커피오름", value, age: "약 2년 전 글" }]).length, 1, `${value} · ${said}`);

  // 7) 검토가 고치지 않았어도 손님이 보는 글에는 꼭 붙는다. 그 밖의 글은 한 글자도 바뀌지 않는다
  const aged = (text: string, facts = old) => { const out = withOldAges(text, facts); assert.deepEqual(oldValueMentions({ a: out }, facts), [], out); assert.equal(withOldAges(out, facts), out, "두 번 붙지 않는다"); return out; };
  assert.equal(aged(quiet), "## 자리\n찾은 값으로는 커피오름 망원점이 1,500원(약 2년 전 글)부터로 가장 쌉니다. 달빛커피는 3,500원입니다.");
  assert.equal(aged("이웃(커피오름 1,500원)보다 비쌉니다."), "이웃(커피오름 1,500원, 약 2년 전 글)보다 비쌉니다.");
  assert.equal(aged("| 커피오름 | **1,500원** |\n| 우리 | 4,500원 |"), "| 커피오름 | **1,500원(약 2년 전 글)** |\n| 우리 | 4,500원 |");
  assert.equal(aged("10평 공사는 1,500만 원입니다. 하루 51잔입니다.", setup), "10평 공사는 1,500만 원(약 2년 전 글)입니다. 하루 51잔입니다.");
  assert.equal(aged("커피오름은 150만 원 ~ 200만 원을 받습니다.", [{ name: "커피오름", value: "150만 원 ~ 200만 원", age: "약 1년 전 글" }]), "커피오름은 150만 원 ~ 200만 원(약 1년 전 글)을 받습니다.");
  const chart = '```chart\n{"label":"커피오름","value":"1,500원"}\n```';
  for (const same of [chart, "우리는 1,500원을 깎아 줍니다.", "커피오름은 손님이 많습니다.", "커피오름은 2년 전 글에서 1,500원이었습니다. 커피오름보다 1,500원 비쌉니다.", ""]) assert.equal(aged(same), same);
  assert.equal(withOldAges(quiet, []), quiet);
}
console.log("ok rule-old-values");
