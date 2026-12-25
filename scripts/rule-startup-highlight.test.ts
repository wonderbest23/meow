import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STARTUP_SOURCE_LIST_URL, type StartupNotice } from "../lib/startup-info/domain";
import { keyParts } from "../lib/startup-info/highlight";
import { MATCH_VERDICTS, matchView, orderByMatch } from "../lib/startup-info/match";
import { ko } from "../lib/i18n/messages/ko";

/*
 * 창업 정보 — 한 번 눌러 고르기 · 핵심 굵게 · 분야(2026-12-18 사장님: "버튼 하나로 클릭 한 번으로 체크 선별" · "핵심 내용도 노란색 마스킹해서 아 이게 핵심이구나 카테고리는 이거구나").
 *   1 핵심 칠하기(keyParts) — 요약 글에서 금액 · 비율 · 혜택 · 규모를 말하는 수(N개사 · N명 · N개월 · N년 · N회 · N곳)만 칠한다.
 *       나눠도 글자를 잃지 않는다(이으면 원래 글) · 칠할 것이 없으면 아무것도 칠하지 않는다 · 연도(2026년 · 26년도) · 날짜 · 차수(제3회)는 칠하지 않는다
 *   2 조건은 고르는 순간 바로 — 조건 칸에 [저장] 단추가 없다 · 고를 때마다 부르는 쪽에 넘기고, 부르는 쪽은 저장하고 다시 가른다(칸을 닫지 않는다)
 *   3 판정 단추 셋 — [맞아요 N] [확인 필요 N] [조건 다름 N] · 눌린 상태를 알린다 · 0건이면 눌리지 않는다 · 누르면 그 판정만, 다시 누르면 기본(맞아요 → 확인 필요)
 *   4 카드 — 맨 앞에 분야 표(아이콘 + 묶음 이름) · 요약의 핵심은 <mark>
 *     ('대상' 한 줄 — 대상 글 전체 칠함 — 은 2026-12-19 사장님 요청으로 제목 아래 핵심 칩 셋(금액 · 혜택 종류 · 누가)으로 바뀌었다: rule-startup-useful 3)
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const keys = (text: string) => keyParts(text).filter((part) => part.key).map((part) => part.text);

// ── 1 핵심 칠하기 ──
{
  const table: Array<[string, string[]]> = [
    ["최대 1억 원까지 사업화 자금을 지원합니다.", ["최대 1억 원"]],
    ["선정 기업당 1,500만 원 지원, 총 20개사 선발", ["1,500만 원", "총 20개사"]],
    ["5천만원 한도 융자, 금리 2.5% 이내", ["5천만원 한도", "2.5% 이내"]],
    ["1인당 100만원 이내 교육비 지원", ["100만원 이내"]],
    ["사업화 자금 1억 5천만 원과 멘토링", ["1억 5천만 원"]],
    ["매출 30% 이상 성장한 기업", ["30% 이상"]],
    ["2027년 1월 5일부터 3개월간 멘토링 10회 제공", ["3개월", "10회"]],
    ["예비창업자 30명 선발, 최대 6개월 입주 공간 제공", ["30명", "최대 6개월"]],
    ["창업 7년 이내 기업, 전국 5곳 거점 운영", ["7년 이내", "5곳"]],
    ["1년 지원 후 2년 연장", ["1년", "2년"]],
    ["2026년 하반기 창업기업 모집(접수 2026.12.31까지)", []],
    ["26년도 사업 안내", []],
    ["12월 31일 마감, 2026. 12. 31.(목) 18:00", []],
    ["제3회 창업경진대회 참가 기업 모집", []],
    ["창업 교육과 멘토링을 지원합니다.", []],
    ["", []],
  ];
  for (const [text, want] of table) {
    const parts = keyParts(text);
    assert.equal(parts.map((part) => part.text).join(""), text, `잃는 글자 없음: ${text}`);
    assert.ok(parts.every((part) => part.text.length > 0), `빈 조각 없음: ${text}`);
    for (let i = 1; i < parts.length; i++) assert.ok(parts[i].key !== parts[i - 1].key, `같은 종류 조각이 붙어 있지 않다: ${text}`);
    assert.deepEqual(keys(text), want, `칠하는 곳: ${text}`);
  }
  assert.deepEqual(keyParts("창업 교육"), [{ text: "창업 교육", key: false }], "칠할 것이 없으면 글 한 조각 그대로");
  assert.deepEqual(keyParts(""), []);
  // 아무 글이나 — 잃는 글자 없음 · 연도 · 날짜 숫자는 칠하지 않는다
  let seed = 11;
  const bits = ["2026년", " ", "1억", "원", "만", "천", "3", "%", "개사", "명", "회", "곳", "개월", "년", "제", "이내", "최대", ",", "12월", "31일", ".", "도", "창업", "지원"];
  for (let n = 0; n < 2000; n++) {
    const text = Array.from({ length: 1 + (n % 12) }, () => { seed = (seed * 1103515245 + 12345) % 2147483648; return bits[seed % bits.length]; }).join("");
    assert.equal(keyParts(text).map((part) => part.text).join(""), text, `잃는 글자 없음: ${text}`);
  }
  for (const year of ["2026년", "2027년도", "2026년 상반기", "올해 2026년", "'26년"]) assert.deepEqual(keys(year), [], `연도는 칠하지 않는다: ${year}`);
}

// ── 2 판정 단추 셋이 보여 줄 목록 ──
{
  const notice = (id: string, region: string): StartupNotice => ({ id, source: "kstartup", title: "창업 지원 공고", org: "", region, field: "", target: "", stages: [], stageYears: [], startDate: null, endDate: null, summary: "", url: STARTUP_SOURCE_LIST_URL.kstartup });
  assert.deepEqual([...MATCH_VERDICTS], ["fit", "check", "out"]);
  const ordered = orderByMatch([notice("1", "부산"), notice("2", ""), notice("3", "서울"), notice("4", "전국"), notice("5", "대구")], { region: "서울" })!;
  const ids = (only: Parameters<typeof matchView>[1]) => { const view = matchView(ordered, only); return [view.active, view.notices.map((n) => n.id)]; };
  assert.deepEqual(ids(null), [null, ["3", "4", "2"]], "아무것도 누르지 않으면 맞아요 → 확인 필요(조건 다름은 빠진다)");
  assert.deepEqual(ids("fit"), ["fit", ["3", "4"]]);
  assert.deepEqual(ids("check"), ["check", ["2"]]);
  assert.deepEqual(ids("out"), ["out", ["1", "5"]], "조건 다름을 누르면 그것만");
  const noOut = orderByMatch([notice("3", "서울")], { region: "서울" })!;
  assert.deepEqual(matchView(noOut, "out"), { active: null, notices: noOut.fit }, "0건 단추가 눌려 있던 채로 조건이 바뀌면 기본으로 돌아간다");
}

// ── 3 화면 소스 ──
{
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  const form = strip(read("app/plan/explore/StartupMatchProfile.tsx"));
  const css = read("app/plan/explore/startup-info.module.css").replace(/\/\*[\s\S]*?\*\//g, "");

  // 고르는 순간 바로 — 저장 단추 없음
  assert.ok(!/data-startup-profile-save|explore\.startup\.match\.save|onSave/.test(form), "조건 칸에 [저장] 단추가 없다");
  assert.ok(!/onSave|saveProfile/.test(section), "부르는 쪽도 저장 단계가 없다");
  assert.match(form, /const commit = \(next: Draft\)/, "고를 때마다 한 곳(commit)에서 넘긴다");
  assert.ok((form.match(/onChange\(/g) ?? []).length === 1 && /onChange\(fromDraft\(/.test(form), "넘길 때는 늘 같은 읽기 함수(fromDraft → parseStartupProfile)를 지난 조건 — 다른 길로 넘기지 않는다");
  assert.equal((form.match(/onChange=\{\(event\) => commit\(/g) ?? []).length, 2, "고르는 칸(select 한 곳에서 다섯) · 나이 칸 모두 바로 넘긴다");
  assert.match(form, /const toggle = \(trait: MatchTrait\) => commit\(/, "해당 사항 알약도 누르는 순간 넘긴다");
  for (const mark of ["data-startup-profile-clear", "data-startup-profile-close"]) assert.ok(form.includes(mark), `[지우기] · [닫기]는 남는다 — ${mark}`);
  // 조건은 한 곳(use-taste.ts setProfile)에서 읽고 저장한다 — 세 화면이 같은 조건을 쓴다(2026-12-25 '맞추기' › '내 조건')
  const fit = strip(read("app/plan/explore/FitSheet.tsx")), box = strip(read("app/plan/explore/use-taste.ts"));
  assert.match(fit, /onChange=\{taste\.setProfile\}/); assert.match(fit, /onClear=\{taste\.clear\}/);
  const apply = box.match(/const setProfile = useCallback\(\(next: StartupProfile\) => \{([\s\S]*?)\n  \}, \[[^\]]*\]\);/);
  assert.ok(apply, "setProfile 이 있다");
  assert.ok(!/onClose|close\(/.test(apply![1]), "고를 때마다 칸을 닫지 않는다");
  assert.match(apply![1], /parseStartupProfile\(next\)/); assert.match(apply![1], /saveProfile\(clean\)/);
  assert.match(box, /localStorage\.setItem\(STARTUP_PROFILE_STORAGE_KEY/); assert.match(box, /localStorage\.removeItem\(STARTUP_PROFILE_STORAGE_KEY/);
  assert.ok(!/fetch\(|sendBeacon|\/api\//.test(box + fit), "조건 · 본 것은 이 기기에만(서버로 보내지 않는다)");

  // 판정 단추 셋
  assert.match(section, /MATCH_VERDICTS\.map\(/, "단추 셋은 판정 표에서");
  assert.match(section, /data-startup-verdict-chip=\{verdict\}/);
  const chip = section.match(/<button\b(?:(?!<button)[\s\S])*?data-startup-verdict-chip=\{verdict\}>/)?.[0] ?? "";
  assert.match(chip, /aria-pressed=\{/, "눌린 상태를 알린다"); assert.match(chip, /disabled=\{/, "0건이면 눌리지 않는다"); assert.match(chip, /onClick=/);
  assert.match(section, /matchView\(matched, only\)/, "보여 줄 목록은 규칙 함수로");
  assert.ok(!/data-startup-out-toggle|explore\.startup\.match\.showOut|explore\.startup\.match\.summary/.test(section), "글 한 줄 · '조건이 다른 공고 보기' 단추는 단추 셋으로 바뀌었다");
  assert.match(section, /data-startup-verdicts=""[^>]*data-startup-count=|data-startup-count=[^>]*data-startup-verdicts=""/, "단추 줄에 보이는 수(data-startup-count)");
  assert.match(css, /\.verdicts \{[^}]*flex-wrap: wrap/, "단추 줄은 줄바꿈(320 에서 넘치지 않게)");
  assert.match(css, /\.verdictChip \{[^}]*min-height: 44px/, "누르는 자리 44");
  assert.match(css, /\.verdictChip\[aria-pressed=true\]/); assert.match(css, /\.verdictChip:disabled/);

  // 카드 — 분야 표 · 핵심 칩 · 형광펜
  assert.match(section, /const group = groupOf\(notice\.field\)/);
  assert.match(section, /data-startup-group=\{group\}/);
  assert.match(section, /t\(`explore\.startup\.group\.\$\{group\}`\)/, "분야는 글자로(그림 네모 · 색 배지 없음 — 2026-12-25)");
  // 바뀜(2026-12-19): '대상' 한 줄(대상 목록 통째 칠하기)은 없앴다. 바뀜(2026-12-25 사장님 "AI특유 슬롭 디자인쓰지말고"): 형광펜 대신 크기와 굵기 — 누가 = 검정 한 줄 · 요약의 금액 · 수 = 굵게
  assert.match(section, /\{who \? <span className=\{styles\.who\} data-startup-keyrow="">/, "누가 · 무엇이 있을 때만 핵심 줄");
  assert.match(section, /const who = noticeKeyChips\(notice\)\.map\(/, "핵심 줄은 규칙 함수로");
  assert.match(section, /summaryParts\(notice\.summary\)\.map\([^\n]*part\.key \? <b\b/, "요약은 핵심만 굵게");
  assert.match(css, /\.summary b \{[^}]*color: var\(--ui-ink\)[^}]*font-weight: 700/);
  assert.ok(!/<mark\b/.test(section) && !/--app-marker|--app-on-marker/.test(css), "형광펜을 쓰지 않는다");
  assert.match(css, /\.who \{[^}]*overflow-wrap: anywhere/); assert.match(css, /\.facts, \.summary \{[^}]*overflow-wrap: anywhere/, "긴 이름도 320 에서 넘치지 않게");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|box-shadow/.test(css), "토큰 색만 · 그림자 없음");

  // 문구 — 다섯 언어
  const want = ["explore.startup.key", "explore.startup.match.chips", "explore.startup.match.chip.fit", "explore.startup.match.chip.check", "explore.startup.match.chip.out"];
  for (const key of want) {
    assert.ok(key in ko, `문구 표에 ${key}`);
    for (const lang of ["en", "ja", "zh", "vi"]) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"${key}":`), `${lang}: ${key}`);
  }
  assert.equal(ko["explore.startup.match.chip.fit" as keyof typeof ko], "맞아요");
  assert.equal(ko["explore.startup.match.chip.check" as keyof typeof ko], "확인 필요");
  assert.equal(ko["explore.startup.match.chip.out" as keyof typeof ko], "조건 다름");
  assert.equal(ko["explore.startup.key" as keyof typeof ko], "핵심");
}

/* 나이를 쓰는 중이어도 다른 칸 고르기는 바로 적용된다 — 맞지 않는 나이만 빼고 넘긴다(독립 대조 2026-12-18: 나이 '3' 뒤 지역을 골라도 목록이 그대로) */
{
  const form = readFileSync(join(ROOT, "app/plan/explore/StartupMatchProfile.tsx"), "utf8");
  const commit = /const commit = \(next: Draft\) => \{[\s\S]*?\n  \};/.exec(form)?.[0] ?? "";
  assert.ok(commit, "commit 을 찾지 못함");
  assert.ok(!/\breturn;/.test(commit), "commit 이 나이 때문에 통째로 돌아간다");
  assert.match(commit, /onChange\(fromDraft\(ageOk \? next : \{ \.\.\.next, age: "" \}\)\)/);
}

console.log("rule-startup-highlight: ok");
