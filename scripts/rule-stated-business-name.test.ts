import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/*
 * 손님이 댄 가게 이름이 사업 이름이다 — 2026-12-24 운영 앱 관찰(자율 대화 /api/talk · 보기 칩 [새 사업으로] 길).
 *   "새 사업으로 시작할게요. 가게 이름은 '꽃담'이에요. 분당 정자동에서 꽃집을 …" → 사업 이름 '새가게'
 *   '아이스24' → '아이스크림 할인점' · '하루 수학 공부방' → '아파트공부방' · '말끔 입주청소' → '입주청소' · '바삭한 치킨' → '배달 전문 치킨' …(아홉 건 모두)
 *   이 이름이 홈페이지 머리글 · 사업 목록 · "원래 사업(○○)으로 이어 갈까요?" 물음에 그대로 쓰여 손님이 지은 이름이 어디에도 안 나왔다.
 * 까닭: 사업을 만드는 길(startBusiness → action "start")은 이름을 읽지 않고 세부 업종 사전의 낱말로 이름을 지었다(nameFromKind).
 *   그 사전이 절차 말까지 읽어 '새 사업으로 … 가게'가 새(조류) 가게 줄에 걸렸고, 칩 길에는 그 차례에 AI 도구 호출이 없어 이름을 넣을 곳이 없었다.
 * 확정 이름은 뒤에 아무도 덮지 않고 가게 이름 물음도 꺼진다 — 그래서 틀리게 읽느니 안 읽는다. '아닌 말 목록'이 아니라 확정하는 틀을 좁힌다(2026-12-24 독립 대조 FAIL:
 *   따옴표 없는 '가게 이름은 정하는 중이에요' → '정하는 중', '이름은 김민수입니다' → '김민수', '친구 가게 이름은 …', "'성심당'이라는 가게에서 일했어요", "'꽃담'은 안 돼요", '콩순이예요' → '콩순').
 * 규칙(모든 사업 — 사업 낱말 없음 · 표현 틀은 표 한 곳 data/talk/stated-name.json · 읽는 코드 한 곳 lib/plan-builder/stated-name.ts):
 *   1) 사업을 시작하는 말에서 가게 · 업체 · 상호 이름을 따옴표로 분명히 댔으면 그 이름을 읽는다 — 틀은 하나뿐:
 *      (우리 · 저희 · 제) 이름표 + 따옴표 + 맺는 말로 문장 끝
 *      "'○○'(이)라는 가게를 열 · 하 · 운영 …" 틀은 읽지 않는다(2026-12-24 두 번째 독립 대조 FAIL: "지금 '꽃담'이라는 가게를 하고 있어요. 새로 반찬가게를 내려고 해요" → 새 사업 이름이 '꽃담'으로 확정
 *      — 지금 하는 가게와 새로 여는 가게를 틀로 가를 수 없다 · 3g).
 *   2) 이름을 대지 않았으면 읽지 않는다.
 *   3) 이름처럼 보이지만 아닌 말은 읽지 않는다 — 문장 목록과 성질 둘 다: (a) 따옴표 없는 말은 어떤 이름표 · 맺는 말 조합에서도 (b) 따옴표 뒤에 맺는 틀 밖의 말이 오면
 *      (c) 이름표 앞에 다른 말이 있으면(친구 가게 이름 · 강아지 이름) (d) 맨 '이름'은 (e) 따옴표 안 글자는 한 글자도 안 잘린다 (f) 꺾쇠가 든 이름은
 *      (g) 이름표 문장이 없으면 따옴표 + (이)라는 + 가게 · 업체 · 회사 · 브랜드 … 뒤에 어떤 동사 꼴이 와도 (h) 글 전체에 따옴표 친 이름 후보가 둘 이상이면(이름표 문장 밖 포함 — "… 아니다 '꽃길'로 할게요").
 *   4) 읽은 이름은 사업을 만드는 모든 길(칩 [새 사업으로] · 첫 사업 문장 · save_facts)에서 사업 이름으로 확정된다(nameConfirmed) — 목록 · 물음에 그 이름.
 *   5) 확정된 이름은 뒤에 사실을 더 넣어도 바뀌지 않는다.
 *   6) 이름을 대지 않았으면 예전처럼 짓는다 — 다만 절차 말('새 사업으로 시작할게요')은 이름도 업종 짐작도 바꾸지 않는다(절차 말을 붙인 말 = 뺀 말 · 마침표 · 쉼표 · 부호 없이 이어 말해도).
 *   6c) 절차 말을 뺀 글은 절차 말에서 남은 부호 · 빈칸으로 시작하지 않는다 — 맺는 말은 표 한 줄(procedureEndings)을 통째 틀 · 앞말 틀이 같이 읽고, 앞말을 뺀 문장에 부호만 남으면 통째로 뺀다.
 *      (2026-12-24 네 번째 독립 대조 FAIL: "새 사업을 시작하려고 합니다. 분당에서 꽃집을 열려고 해요" → 임시 이름 '. 분당에서 꽃집을 열려고 해요') 짐작(estimateIntake)은 처음부터 끝까지 뺀 글 하나만 본다.
 *   7) 이름을 따옴표로 댄 문장의 업종 짐작(종류 · 분류 코드 · 채운 답)은 이름 읽기를 끈 것과 같다 — 짐작하는 길은 이름 읽기를 부르지 않고, 이 PR 이 짐작에 주는 영향은 절차 말 빼기 하나뿐이다.
 *      (2026-12-24 세 번째 독립 대조 FAIL: 이름 구절을 빼고 짐작하니 '하루 수학' + 학원 → 수학학원/85501 이 그냥 학원이 됐다 · '달빛 가죽' + 공방 → 교육 공방 · '우주 보드게임' + 카페 → 음식 카페.
 *       예전 7 · 7b '이름을 붙인 말의 짐작 = 뺀 말의 짐작'은 틀린 규칙이라 걷어냈다 — 이름 속 낱말도 업종 단서다. 틀리느니 main 그대로.)
 *   8) 읽는 코드에는 우리말 낱말이 없다(표 한 곳) · 자율 대화가 사업을 만드는 곳은 startBusiness 하나.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const TABLE = JSON.parse(read("data/talk/stated-name.json")) as Record<string, unknown>;
const list = (key: string) => (TABLE[key] as string[] | undefined) ?? [];
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const PROCEDURE = "새 사업으로 시작할게요.";
/**
 * 운영에서 본 아홉 건 — 이름을 댄 구절(naming)과 사업 이야기(talk)를 따로 적어 6)에서 절차 말을 뺀 말과 견준다.
 * read: false 둘은 이름표 낱말 없이 맨 '이름'으로 댄 말이다 — '이름은 김민수입니다'(사람 이름)와 틀이 같아 코드는 확정하지 않는다(좁힌 것 — 2026-12-24 독립 대조).
 *   이 둘은 예전처럼 업종 이름으로 지어지고(확정 아님), AI 가 save_facts 의 name 으로 넣는 길에 맡긴다.
 */
const SEEN: Array<{ name: string; naming: string; talk: string; read?: false }> = [
  { name: "꽃담", naming: "가게 이름은 '꽃담'이에요.", talk: "분당 정자동에서 꽃집을 열려고 해요." },
  { name: "아이스24", naming: "가게 이름은 '아이스24'예요.", talk: "인천 아파트 단지 상가에 무인 아이스크림 할인점을 열려고 해요." },
  { name: "하루 수학 공부방", naming: "이름은 '하루 수학 공부방'이에요.", talk: "대전 둔산동 아파트에서 초등 수학 공부방을 하려고 해요.", read: false },
  { name: "말끔 입주청소", naming: "업체 이름은 '말끔 입주청소'예요.", talk: "부산 해운대 · 수영구에서 입주 청소를 하려고 해요." },
  { name: "바삭한 치킨", naming: "가게 이름은 '바삭한 치킨'이에요.", talk: "대구 수성구에서 배달 전문 치킨집을 하려고 해요." },
  { name: "달콤공방", naming: "가게 이름은 '달콤공방'이에요.", talk: "선물용 구움과자 공방을 열려고 해요." },
  { name: "숨 필라테스", naming: "이름은 '숨 필라테스'예요.", talk: "성수동에서 소그룹 필라테스를 하려고 해요.", read: false },
  { name: "콩이네 미용실", naming: "가게 이름은 '콩이네 미용실'이에요.", talk: "소형견 전문 애견미용실을 하려고 해요." },
  { name: "불티 떡볶이", naming: "가게 이름은 '불티 떡볶이'예요.", talk: "중학교 앞에서 분식집을 하려고 해요." },
];
const READ = SEEN.filter((item) => item.read !== false), BARE = SEEN.filter((item) => item.read === false);
const full = (item: { naming: string; talk: string }) => `${PROCEDURE} ${item.naming} ${item.talk}`;

/** 이름을 댄 틀 — 틀마다 여럿(따옴표 종류 · 이름표 종류 · 맺는 말 · 받침 · '이'로 끝나는 이름) */
const NAMED: Array<[string, string]> = [
  ["가게 이름은 \"꽃담\"이에요. 분당에서 꽃집을 해요.", "꽃담"],
  ["상호는 ‘꽃담’입니다. 꽃집이에요.", "꽃담"],
  ["상호명: '꽃담'\n분당에서 꽃집을 하려고 해요", "꽃담"],
  ["업체명은 “말끔 입주청소”예요.", "말끔 입주청소"],
  ["브랜드 이름은 일단 '달콤공방'으로 정했어요. 구움과자를 팔아요.", "달콤공방"],
  ["회사 이름을 「하루」라고 지었어요.", "하루"],
  ["매장 이름은 '콩이네'라고 지었어요.", "콩이네"],
  ["가게명은 '토이'예요. 장난감을 팔아요.", "토이"],
  ["우리 가게 이름은 '불티 떡볶이'예요. 중학교 앞에서 분식을 팔아요.", "불티 떡볶이"],
  ["저희 가게 이름은 '꽃담'으로 할게요. 꽃집이에요.", "꽃담"],
  ["분당에서 꽃집을 열려고 해요. 그리고 가게 이름은 '꽃담'이에요.", "꽃담"],
  // '이'로 끝나는 이름 — 따옴표 안 글자는 그대로다('민수네 떡볶' · '콩순' · '야옹' 으로 잘리지 않는다)
  ["가게 이름은 '민수네 떡볶이'예요. 분식집이에요.", "민수네 떡볶이"],
  ["가게 이름은 '콩순이'예요.", "콩순이"],
  ["상호는 '멍멍이'예요. 애견용품을 팔아요.", "멍멍이"],
  ["가게 이름은 '야옹이'라고 지었어요.", "야옹이"],
];
/**
 * '○○'(이)라는 가게를 … — 읽지 않는다. 예전 시험은 앞의 넷을 '읽는다'로 적었다 — 좁힌 것이다: 같은 틀이 지금 하고 있는 가게의 이름도 말해서(아래 RUNNING) 새 사업 이름으로 확정하면 틀린다.
 * 이 말들은 예전처럼 업종 이름으로 지어지고 AI 의 save_facts name 길에 맡긴다.
 */
const CALLED_SHOP = [
  "분당에서 '꽃담'이라는 가게를 열려고 해요.",
  "'숨 필라테스'라는 가게를 열 거예요.",
  "저는 '꽃담'이라는 가게를 하려고 해요. 꽃집이에요.",
  "'멍멍이'라는 가게를 열어요.",
];
/** 2026-12-24 두 번째 독립 대조 FAIL 네 문장 — 지금 하고 있는 가게의 이름이 새 사업 이름으로 확정됐다. title: main 에서 지어지는 이름(잰 값이 있는 것만) */
const RUNNING: Array<{ said: string; title?: string }> = [
  { said: "지금 '꽃담'이라는 가게를 하고 있어요. 새로 반찬가게를 내려고 해요", title: "반찬가게" },
  { said: "'꽃담'이라는 가게를 운영하고 있어요. 이번에 카페를 하나 더 열려고 해요" },
  { said: "새 사업으로 시작할게요. 제가 '꽃담'이라는 가게를 하고 있어요. 이번에는 네일샵을 차리려고 해요" },
  { said: "저는 '하루'라는 회사를 운영하고 있습니다. 부업으로 카페를 창업하려고 합니다" },
];
/** 글 전체에 따옴표 친 이름 후보가 둘 이상 — 이름표 문장은 하나여도 어느 쪽인지 모른다 */
const TWO_QUOTED = [
  "가게 이름은 '꽃담'이에요. 아니다 '꽃길'로 할게요",
  "가게 이름은 '꽃담'이에요. 아니다, \"꽃길\"로 할게요.",
  "가게 이름은 '꽃담'이에요. '꽃길'도 생각 중이에요.",
  "'꽃길'은 별로예요. 가게 이름은 '꽃담'이에요.",
  "상호는 '꽃담'입니다. 원래 '하루'라는 회사를 운영하고 있습니다.",
  "가게 이름은 '꽃담'이에요. 지금은 '달빛'이라는 가게를 하고 있어요.",
];
/**
 * 따옴표 없이 댄 이름 — 읽지 않는다. 어디까지가 이름인지('민수네 떡볶이예요' → '민수네 떡볶'), 이름인지 사정인지('정하는 중이에요' · '개인사업자예요')를 틀로 가를 수 없다.
 * 예전 시험은 이 말들을 '읽는다'로 적었다 — 좁힌 것이다(틀리게 읽느니 안 읽는다). 이 말들은 예전처럼 업종 이름으로 지어지고 AI 의 save_facts name 길에 맡긴다.
 */
const UNQUOTED = [
  "상호명: 꽃담\n분당에서 꽃집을 하려고 해요",
  "가게 이름은 꽃담이에요. 분당 정자동에서 꽃집을 열려고 해요.",
  "가게 이름은 아이스24예요. 무인 아이스크림 할인점이에요.",
  "업체 이름은 말끔 입주청소예요. 부산에서 입주 청소를 해요.",
  "이름은 하루 수학 공부방입니다. 초등 수학을 가르쳐요.",
  "상호는 꽃담이고 분당에서 꽃집을 해요.",
  "매장 이름은 콩이네라고 지었어요.",
  "가게명은 토이예요. 장난감을 팔아요.",
  "숨 필라테스라는 가게를 열려고 해요.",
  "꽃담이라는 상호로 꽃집을 열 거예요.",
  "가게 이름은 민수네 떡볶이예요.",
  "가게 이름은 콩순이예요.",
  "상호는 멍멍이예요.",
  "가게 이름은 야옹이라고 지었어요.",
  "멍멍이라는 가게를 열어요.",
];
/** 이름을 대지 않은 말 */
const UNNAMED = [
  "분당 정자동에서 꽃집을 열려고 해요.",
  "새 사업으로 시작할게요. 대구 수성구에서 배달 전문 치킨집을 하려고 해요.",
  "동네에서 작은 카페를 차리고 싶어요. 손님은 주로 주민이에요.",
  "온라인으로 수제 비누를 팔고 싶어요",
  "새 사업으로",
];
/** 이름처럼 보이지만 아닌 말 — 못 정함 · 고민 · 물음 · 부탁 · 사람 이름 · 방식 · 남의 가게 · 옛 가게 · 부정 · 조건 · 나열 · 번호 */
const LOOKALIKE = [
  "이름은 아직 못 정했어요. 분당에서 꽃집을 열려고 해요.",
  "가게 이름은 아직 미정이에요.",
  "가게 이름은 '꽃담'으로 할까 고민 중이에요.",
  "가게 이름은 '꽃담' 아니면 '꽃길'이에요.",
  "가게 이름은 '꽃담'이 어떨까요?",
  "가게 이름이 뭐가 좋을까요?",
  "가게 이름은 추천해 주세요. 꽃집이에요.",
  "가게 이름 좀 지어 주세요.",
  "상호는 나중에 정할게요.",
  "제 이름은 김민수예요. 꽃집을 열려고 해요.",
  "강아지 이름은 '콩이'예요. 애견미용실을 하려고 해요.",
  "가게 이름은 영어로 지었어요.",
  "가게 이름은 한글로 할게요.",
  "가게 이름은 없어요.",
  "가게 이름은 비밀이에요.",
  "'스타벅스'라는 가게 같은 카페를 하고 싶어요.",
  "분당에 꽃담이라는 가게가 있는데 그 옆에서 카페를 하려고요.",
  "저는 꽃담이라는 가게에서 일했어요. 이제 제 꽃집을 열려고요.",
  "가게 이름은 010-1234-5678이에요.",
  "가게 이름이 중요하다고 들었어요.",
  // 2026-12-24 독립 대조 ① 이름표 + 맺는 말이 이름 아닌 말을 읽었다
  "가게 이름은 정하는 중이에요. 카페를 하려고 해요.",
  "가게 이름은 정할 예정이에요.",
  "가게 이름은 천천히 정할 거예요.",
  "상호는 추후 결정입니다.",
  "상호: 추후 결정",
  "상호는 간이과세자로 할 거예요.",
  "상호는 개인사업자예요.",
  "상호는 등록 전이에요.",
  "브랜드 이름은 영어예요.",
  "가게 이름은 딸 이름이에요.",
  "가게 이름은 귀여운 느낌이에요.",
  "가게 이름은 바꿀 거예요.",
  "가게명: 정해지면 알려드릴게요",
  // ② 사람 이름
  "이름은 김민수입니다. 카페를 열려고 해요.",
  "이름은 '김민수'입니다. 카페를 열려고 해요.",
  "제 이름은 '김민수'예요. 카페를 열려고 해요.",
  // ③ 남의 가게 · 옛 가게
  "친구 가게 이름은 '꽃담'이에요. 저는 카페를 하려고 해요.",
  "옆 가게 이름은 '꽃담'이에요. 저는 카페를 하려고 해요.",
  "경쟁 업체 이름은 '말끔'이에요. 입주 청소를 하려고 해요.",
  "거래처 상호는 '대성'이에요. 저는 납품을 해요.",
  "이전 가게 이름은 '꽃담'이었어요. 이제 카페를 하려고 해요.",
  "이전 가게 이름은 '꽃담'이에요. 이제 카페를 하려고 해요.",
  "다니던 회사 이름은 '대성'이에요. 퇴사하고 카페를 차려요.",
  "언니가 '꽃담'이라는 가게를 해요. 저는 카페를 하려고 해요.",
  "친구는 '꽃담'이라는 가게를 열 거예요. 저는 카페를 하려고 해요.",
  "예전에 '꽃담'이라는 가게를 했었어요. 이제 카페를 하려고 해요.",
  "'꽃담'이라는 가게를 열었어요. 지금은 접고 카페를 하려고 해요.",
  // ④ '○○이라는 가게' 뒤가 여는 말이 아니다
  "'성심당'이라는 가게에서 일했어요. 이제 빵집을 열고 싶어요.",
  "성심당이라는 가게에서 10년 일했어요.",
  "스타벅스라는 브랜드를 좋아해요.",
  "'스타벅스'라는 브랜드를 좋아해요.",
  "'쿠팡'이라는 회사에 납품해요.",
  "배민이라는 업체를 통해 배달할 거예요.",
  "'배민'이라는 업체를 통해 배달할 거예요.",
  "'성심당'이라는 가게를 하시는 분께 배웠어요.",
  "'성심당'이라는 가게를 하던 분께 배웠어요.",
  "'꽃담'이라는 가게를 열지 고민이에요.",
  "'꽃담'이라는 가게를 하면 안 될 것 같아요.",
  // ⑤ 따옴표 뒤의 부정 · 조건 · 나열
  "'꽃담'이라는 이름은 싫어요.",
  "가게 이름은 '꽃담'은 안 돼요.",
  "가게 이름은 '꽃담'이었는데 바꿀 거예요.",
  "'꽃담'이었는데 바꿀 거예요.",
  "가게 이름은 '꽃'이 들어가면 좋겠어요.",
  "가게 이름은 '스타벅스' 느낌이면 해요.",
  "가게 이름은 '꽃담', '꽃길' 중에 골라요.",
  "가게 이름은 '꽃담'이에요 근데 바꿀 거예요.",
  "가게 이름은 '꽃담'이에요, 아니 '꽃길'이에요.",
  "가게 이름은 '꽃담'이에요. 아니, 가게 이름은 '꽃길'이에요.",
  "가게 이름은 '꽃담'이에요. 근데 가게 이름은 바꿀 수도 있어요.",
  "가게 이름은 '미정'이에요.",
  // ⑥ 화면 · 저장에 안전하지 않은 이름
  "가게 이름은 '<b>꽃담</b>'이에요.",
  "가게 이름은 <꽃담>이에요.",
  `가게 이름은 '${"꽃".repeat(41)}'이에요.`,
  "가게 이름은 ''예요.",
];
/** 따옴표 뒤에 오면 확정이 아닌 말(맺는 틀 밖) — 3b 에서 모든 이름표와 곱한다 */
const NOT_CLOSING = ["은 안 돼요", "는 싫어요", "이었는데 바꿀 거예요", "였어요", "이 들어가면 좋겠어요", " 느낌이에요", " 같은 느낌이에요", ", '꽃길' 중에 골라요", " 아니면 '꽃길'이에요", "말고 다른 걸로 할게요", "으로 할까 해요", "이면 좋겠어요", "은 어때요", "처럼 짓고 싶어요", "으로 하려다 말았어요", "이라고 하면 이상할까 봐요", " 비슷하게 지을 거예요", "도 생각해 봤어요", "인데 바꿀 거예요", "이고 간판은 아직이에요"];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory"; process.env.INTAKE_ESTIMATE = "1"; process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const reader = await import("../lib/plan-builder/stated-name").catch(() => null);
  const statedBusinessName = reader?.statedBusinessName ?? (() => null);
  /** 표에서 만든 조합 재료 — 이름표(가게 이름 · 업체명 · 상호 …) · 따옴표 · 맺는 말(이에요 · (이)라고 지었어요 · (으)로 정했어요 …) */
  const LABELS = [...list("owners").flatMap((owner) => list("labels").flatMap((label) => label.length > 1 ? [`${owner} ${label}`, `${owner}${label}`] : [`${owner}${label}`])), ...list("standalone")];
  const QUOTES = (TABLE.quotes as string[][] | undefined) ?? [];
  const CLOSINGS = [...list("copulas"), ...list("markers").flatMap((marker) => list("verbs").flatMap((verb) => [`${marker} ${verb}`, `${marker}${verb}`]))];

  await rule("1) 이름을 분명히 댄 말 — 운영에서 본 아홉 건과 틀마다 여러 말에서 그 이름을 읽는다", () => {
    assert.ok(reader, "읽는 코드(lib/plan-builder/stated-name.ts)가 있다");
    for (const item of READ) assert.equal(statedBusinessName(full(item)), item.name, full(item));
    for (const [said, name] of NAMED) assert.equal(statedBusinessName(said), name, said);
    // 틀 ㉠ 의 모든 조합 — 이름표 × 따옴표 × 맺는 말 × 앞말: 따옴표 안 글자 그대로 읽는다('이'로 끝나는 이름도 한 글자도 안 잘린다)
    let count = 0;
    for (const label of LABELS) for (const [open, close] of QUOTES) for (const closing of CLOSINGS) for (const lead of ["", ...list("possessors").map((word) => `${word} `)]) for (const name of ["꽃담", "민수네 떡볶이", "콩순이", "아이스24"]) {
      const said = `${lead}${label}은 ${open}${name}${close}${closing}. 분당에서 열려고 해요.`;
      assert.equal(statedBusinessName(said), name, said); count++;
    }
    assert.ok(count > 1000, `조합 수: ${count}`);
  });

  await rule("2) 이름을 대지 않은 말 — 읽지 않는다", () => {
    for (const said of UNNAMED) assert.equal(statedBusinessName(said), null, said);
    for (const item of SEEN) assert.equal(statedBusinessName(`${PROCEDURE} ${item.talk}`), null, item.talk);
  });

  await rule("3) 이름처럼 보이지만 아닌 말 — 읽지 않는다(못 정함 · 고민 · 물음 · 부탁 · 사람 이름 · 방식 · 남의 가게 · 번호)", () => {
    for (const said of [...LOOKALIKE, ...UNQUOTED, ...CALLED_SHOP, ...TWO_QUOTED, ...RUNNING.map((item) => item.said)]) assert.equal(statedBusinessName(said), null, said);
    for (const item of BARE) assert.equal(statedBusinessName(full(item)), null, `맨 '이름'은 읽지 않는다: ${item.naming}`);
  });

  await rule("3a) 따옴표 없는 말은 어떤 이름표 · 토 · 맺는 말 조합에서도 확정되지 않는다(조합을 만들어 돌린다)", () => {
    assert.ok(LABELS.length >= 20 && CLOSINGS.length >= 20, `이름표 ${LABELS.length} · 맺는 말 ${CLOSINGS.length}`);
    let count = 0;
    for (const label of [...LABELS, "이름"]) for (const particle of list("particles")) for (const closing of ["", ...CLOSINGS]) for (const lead of ["", "우리 ", "분당에서 "]) for (const value of ["꽃담", "민수네 떡볶이", "콩순이", "아이스24", "정하는 중", "추후 결정", "개인사업자", "딸 이름", "영어"]) {
      for (const said of [`${lead}${label}${particle} ${value}${closing}. 카페를 하려고 해요.`, `${lead}${label}${particle} ${value}${closing}`]) { assert.equal(statedBusinessName(said), null, said); count++; }
    }
    for (const called of list("called")) for (const noun of list("owners")) for (const value of ["꽃담", "멍멍이", "성심당", "숨 필라테스"]) for (const tail of ["를 열려고 해요", "을 열려고 해요", "를 해요", "에서 일했어요", "를 좋아해요"]) {
      const said = `${value}${called} ${noun}${tail}.`; assert.equal(statedBusinessName(said), null, said); count++;
    }
    assert.ok(count > 5000, `조합 수: ${count}`);
  });

  await rule("3b) 따옴표 뒤에 맺는 틀 밖의 말이 오면 확정되지 않는다 — 맺는 말 뒤에 말이 이어져도(문장이 거기서 끝나야 한다)", () => {
    let count = 0;
    for (const label of LABELS) for (const [open, close] of QUOTES) {
      for (const tail of NOT_CLOSING) { const said = `${label}은 ${open}꽃담${close}${tail}. 카페를 하려고 해요.`; assert.equal(statedBusinessName(said), null, said); count++; }
      for (const closing of CLOSINGS) for (const more of [" 근데 바꿀 거예요", ", 아니 다른 이름이에요", " 말고 다른 이름으로 할게요"]) { const said = `${label}은 ${open}꽃담${close}${closing}${more}.`; assert.equal(statedBusinessName(said), null, said); count++; }
    }
    // (이)라는 + 가게 뒤 — 여는 말이 아닌 꼴(여는 말 꼴은 3g)
    for (const noun of list("owners")) for (const tail of ["에서 일했어요", "에 납품해요", "를 좋아해요", "를 통해 팔 거예요", "가 있는데 그 옆이에요", " 같은 곳을 하고 싶어요", "를 하던 분께 배웠어요", "를 열었어요", "를 했었어요", "를 열지 말지 고민이에요", "는 싫어요"]) {
      const said = `'꽃담'이라는 ${noun}${tail}.`; assert.equal(statedBusinessName(said), null, said); count++;
    }
    assert.ok(count > 3000, `조합 수: ${count}`);
  });

  await rule("3c) 이름표 앞에 다른 말이 있으면(남의 가게 · 옛 가게 · 강아지) · 이름표가 든 문장이 둘인데 하나라도 이름을 못 읽으면 · 이름이 둘이면 확정되지 않는다", () => {
    for (const before of ["친구", "옆", "경쟁", "이전", "예전", "다니던", "거래처", "엄마", "남편", "프랜차이즈 본사", "건물 1층"]) for (const label of LABELS) {
      const said = `${before} ${label}은 '꽃담'이에요. 저는 카페를 하려고 해요.`; assert.equal(statedBusinessName(said), null, said);
    }
    for (const label of LABELS) {
      assert.equal(statedBusinessName(`${label}은 '꽃담'이에요. ${label}은 '꽃길'이에요.`), null, label);
      assert.equal(statedBusinessName(`${label}은 '꽃담'이에요. 그런데 ${label}은 바꿀 수도 있어요.`), null, label);
      assert.equal(statedBusinessName(`${label}은 '꽃담'이에요. '꽃길'이라는 가게를 열려고 해요.`), null, label);
      assert.equal(statedBusinessName(`${label}은 '꽃담'이에요. 그리고 ${label}은 '꽃담'으로 정했어요.`), "꽃담", `같은 이름을 두 번: ${label}`);
    }
  });

  await rule("3g) 이름표 문장이 없으면 따옴표 + (이)라는 + 가게 · 업체 · 회사 · 브랜드 … 뒤에 어떤 동사 꼴이 와도 확정되지 않는다(조합을 만들어 돌린다) — 지금 하는 가게와 새로 여는 가게를 틀로 가를 수 없다", () => {
    const STEMS = ["열", "하", "차리", "시작하", "운영하", "오픈하", "개업하", "창업하", "내", "만들", "준비하"];
    /** 줄기 + 씨끝 — 받침 · 모음 조화는 따지지 않는다(틀리게 만든 꼴도 읽히면 안 된다) */
    const ENDINGS = ["려고 해요", "려고요", "려고 합니다", "ㄹ 거예요", "을 거예요", "고 있어요", "고 있습니다", "는 중이에요", "어요", "아요", "여요", "ㅂ니다", "습니다", "고 싶어요", "ㄹ 예정이에요", "기로 했어요", "게 됐어요", "ㄹ게요", "겠습니다"];
    const WHOLE = ["열려고 해요", "열 거예요", "열어요", "엽니다", "해요", "합니다", "할 거예요", "하려고 해요", "하고 있어요", "하고 있습니다", "운영해요", "운영합니다", "운영하고 있어요", "운영 중이에요", "차릴 거예요", "차려요", "차리려고 해요", "시작해요", "시작할게요", "오픈해요", "오픈할 예정이에요", "개업합니다", "창업하려고 합니다", "내려고 해요", "낼 거예요"];
    const VERBS = [...new Set([...WHOLE, ...STEMS.flatMap((stem) => ENDINGS.map((ending) => `${stem}${ending}`))])];
    const QUOTES = (TABLE.quotes as string[][]), OWNERS = list("owners");
    assert.ok(["가게", "업체", "회사", "브랜드"].every((owner) => OWNERS.includes(owner)) && VERBS.length > 200, `임자 낱말 ${OWNERS.length} · 동사 꼴 ${VERBS.length}`);
    let count = 0;
    for (const [name, called] of [["꽃담", "이라는"], ["하루", "라는"], ["숨 필라테스", "라는"], ["멍멍이", "라는"]] as const) for (const owner of OWNERS) for (const verb of VERBS) for (const [open, close] of QUOTES) {
      for (const lead of ["", "저는 ", "지금 ", "분당에서 ", "제가 "]) for (const more of ["", ". 새로 반찬가게를 내려고 해요", ". 꽃집이에요."]) {
        // 따옴표는 종류마다 다 돌리고, 앞말 · 뒷말은 첫 따옴표에서만 곱한다(조합 수)
        if (open !== QUOTES[0]![0] && (lead || more)) continue;
        for (const particle of ["을", "를"]) { const said = `${lead}${open}${name}${close}${called} ${owner}${particle} ${verb}${more}`; assert.equal(statedBusinessName(said), null, said); count++; }
      }
    }
    assert.ok(count > 100000, `조합 수: ${count}`);
  });

  await rule("3h) 글 전체에 따옴표 친 이름 후보가 둘 이상이면 확정되지 않는다 — 이름표 문장 밖의 따옴표도 센다 · 같은 이름을 두 번 댄 것은 하나다", () => {
    const QUOTES = (TABLE.quotes as string[][]);
    for (const said of TWO_QUOTED) assert.equal(statedBusinessName(said), null, said);
    for (const label of LABELS) for (const [open, close] of QUOTES) for (const [other, shut] of QUOTES) for (const more of [`아니다 ${other}꽃길${shut}로 할게요`, `${other}꽃길${shut}도 좋아요`, `지금은 ${other}꽃길${shut}이라는 가게를 하고 있어요`, `간판에는 ${other}꽃길${shut}`]) {
      for (const said of [`${label}은 ${open}꽃담${close}이에요. ${more}`, `${more}. ${label}은 ${open}꽃담${close}이에요.`]) assert.equal(statedBusinessName(said), null, said);
    }
    for (const [open, close] of QUOTES) assert.equal(statedBusinessName(`가게 이름은 ${open}꽃담${close}이에요. 간판에도 ${open}꽃담${close}이라고 쓸 거예요.`), "꽃담", `같은 이름을 두 번: ${open}`);
  });

  const { startBusiness, saveFacts, loadBusiness } = await import("../lib/talk/business");
  const { settleSwitch, switchAsk } = await import("../lib/talk/business-switch");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { readCoach } = await import("../lib/plan-builder/coach");
  const { planDisplayName } = await import("../lib/plan-builder/business-name");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const store = {
    async loadPlan(owner: string, planId: string) { return (await loadPlanState(owner)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(owner: string, command: never) { const { plan, snapshot } = await saveIntakeCommand(owner, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const start = async (owner: string, sentence: string) => {
    const started = await startBusiness(store as never, owner, sentence);
    assert.ok(started.ok, `사업을 만든다: ${sentence}`);
    return started.business;
  };
  const confirmed = async (owner: string, planId: string) => readCoach((await store.loadPlan(owner, planId))!.answers)?.business.nameConfirmed === true;

  await rule("4a) 보기 칩 [새 사업으로] 길 — 따옴표와 이름표로 댄 일곱 건 모두 사업 이름 = 손님이 댄 이름 · 확정 · 목록 이름 · 다음 물음의 이름 (맨 '이름' 두 건은 확정 아님 · 절차 말에서 나온 이름 아님)", async () => {
    for (const [index, item] of BARE.entries()) {
      const owner = `rule-stated-chip-bare-${index}`, old = await start(owner, "중고 명품 가방을 팔아요"), ask = switchAsk({ title: old.title });
      const settled = await settleSwitch({ history: [{ role: "user", text: full(item) }, { role: "assistant", text: ask.question }], message: ask.options[0]!, planId: old.planId }, (sentence) => startBusiness(store as never, owner, sentence) as never);
      assert.equal(settled?.choice, "new", item.name);
      assert.equal(await confirmed(owner, settled!.planId), false, `맨 '이름'은 확정하지 않는다: ${item.naming}`);
      const unled = await start(`rule-stated-chip-bare-unled-${index}`, `${item.naming} ${item.talk}`);
      assert.equal(settled!.title, unled.title, `절차 말을 붙인 말의 이름: ${settled!.title} · 뺀 말의 이름: ${unled.title}`);
      assert.ok(settled!.title.trim() && !PROCEDURE.includes(settled!.title), `이름이 절차 말에서 나왔다: ${settled!.title}`);
    }
    for (const [index, item] of READ.entries()) {
      const owner = `rule-stated-chip-${index}`, old = await start(owner, "중고 명품 가방을 팔아요");
      const ask = switchAsk({ title: old.title });
      const history = [{ role: "user", text: full(item) }, { role: "assistant", text: ask.question }];
      const settled = await settleSwitch({ history, message: ask.options[0]!, planId: old.planId }, (sentence) => startBusiness(store as never, owner, sentence) as never);
      assert.equal(settled?.choice, "new", item.name);
      assert.equal(settled!.title, item.name, `사업 이름: ${settled!.title}`);
      const plan = (await store.loadPlan(owner, settled!.planId))!;
      assert.equal(plan.title, item.name, "저장된 제목");
      assert.equal(planDisplayName(plan), item.name, "목록 이름");
      assert.equal(await confirmed(owner, plan.id), true, "확정 이름(직접 정한 이름과 같은 대접)");
      const next = switchAsk({ title: plan.title });
      assert.ok(next.question.includes(`원래 사업(${Array.from(item.name).length > 12 ? item.name.slice(0, 12).trim() : item.name}`), `다음 물음: ${next.question}`);
      assert.equal((await loadBusiness(store as never, owner, plan.id))!.business.about, full(item), "손님이 한 말은 그대로 남는다");
    }
  });

  await rule("4b) 첫 사업 문장 길(사업 없음 · startBusiness) · save_facts 길 — 같은 이름 · 확정", async () => {
    for (const [index, [said, name]] of [...READ.map((item) => [`${item.naming} ${item.talk}`, item.name] as [string, string]), ...NAMED].entries()) {
      const owner = `rule-stated-first-${index}`, business = await start(owner, said);
      assert.equal(business.title, name, said);
      assert.equal(await confirmed(owner, business.planId), true, `확정: ${said}`);
    }
    const tool = TALK_TOOLS.find((item) => item.name === "save_facts")!, said = full(SEEN[0]!), events: Array<{ type: string; title?: string }> = [];
    const context = { ownerHash: "rule-stated-tool", planId: null, said: [said], history: [], store, remoteAvailable: false, now: () => new Date("2026-12-24T03:00:00Z"), emit: (event: never) => { events.push(event); }, turn: { message: said, say: [], question: "", cards: 0 } } as never;
    await tool.run!(context, { business: said }, "c1");
    assert.equal(events.find((event) => event.type === "plan")?.title, SEEN[0]!.name, `save_facts 로 만든 사업의 이름: ${JSON.stringify(events)}`);
  });

  await rule("5) 확정된 이름은 뒤에 사실을 더 넣어도 그대로", async () => {
    const owner = "rule-stated-keep", business = await start(owner, full(SEEN[4]!));
    const saved = await saveFacts(store as never, owner, business.planId, [{ key: "customer", value: "동네 주민", quote: "동네 주민" }]);
    assert.ok(saved.ok);
    assert.equal((await store.loadPlan(owner, business.planId))!.title, SEEN[4]!.name);
    assert.equal(await confirmed(owner, business.planId), true);
  });

  const guessed = (business: { guessed: unknown }) => JSON.stringify(business.guessed);
  await rule("6) 이름을 대지 않았으면 예전처럼 짓는다 — 절차 말은 이름도 업종 짐작도 바꾸지 않는다(붙인 말 = 뺀 말) · 확정 아님", async () => {
    for (const [index, item] of SEEN.entries()) {
      const plain = await start(`rule-stated-plain-${index}`, item.talk), led = await start(`rule-stated-led-${index}`, `${PROCEDURE} ${item.talk}`);
      assert.equal(led.title, plain.title, `절차 말을 붙인 말의 이름: ${led.title} · 뺀 말의 이름: ${plain.title}`);
      assert.equal(guessed(led), guessed(plain), `절차 말이 짐작을 바꿨다: ${item.talk}`);
      assert.equal(await confirmed(`rule-stated-led-${index}`, led.planId), false, "지은 이름은 확정이 아니다");
      assert.ok(led.title.trim() && !PROCEDURE.includes(led.title), `이름이 절차 말에서 나왔다: ${led.title}`);
    }
    // 절차 말 뒤가 쉼표이거나 부호 없이 이어져도, '사업' 낱말 없이 '새로 시작할게요'여도 같다(2026-12-24 독립 대조: "새 사업으로 시작할게요, 분당에서 꽃 가게를 …" → 여전히 '새가게')
    const LED = ["새 사업으로 시작할게요, ", "새 사업으로 시작할게요 ", "새로 시작할게요. ", "새로 시작할게요, ", "네 새 사업으로 할게요, ", "새 사업으로 ", "새 사업으로, ", "새로운 사업을 시작하려고 해요. ", "다른 사업으로 진행할게요 "];
    for (const [index, talk] of ["분당에서 꽃 가게를 열려고 해요.", "분당에서 꽃 가게를 하려고 해요", ...SEEN.slice(0, 3).map((item) => item.talk)].entries()) {
      const plain = await start(`rule-stated-lead-plain-${index}`, talk);
      for (const [at, lead] of LED.entries()) {
        const led = await start(`rule-stated-lead-${index}-${at}`, `${lead}${talk}`);
        assert.equal(led.title, plain.title, `'${lead}' 를 붙인 말의 이름: ${led.title} · 뺀 말의 이름: ${plain.title}`);
        assert.equal(guessed(led), guessed(plain), `'${lead}' 가 짐작을 바꿨다: ${talk}`);
      }
    }
    // 진짜 사업 이야기는 절차 말이 아니다 — 한 글자도 빠지지 않는다
    for (const said of ["새 가게를 하나 더 내려고 해요", "새 모이를 파는 가게를 하려고 해요", "새로 시작하는 꽃집이에요", "새 사업은 꽃 가게예요", "새로 시작할 사업은 반찬 가게예요", "다른 사업으로 번 돈으로 카페를 차려요"]) assert.equal(reader!.withoutProcedure(said), said, said);
    assert.equal(reader!.withoutProcedure("새 사업으로 시작할게요, 분당에서 꽃 가게를 열려고 해요"), "분당에서 꽃 가게를 열려고 해요");
    assert.equal(reader!.withoutProcedure("새로 시작할게요. 분당에서 꽃 가게를 열려고 해요"), "분당에서 꽃 가게를 열려고 해요");
    for (const [index, said] of [...LOOKALIKE, ...UNQUOTED, ...CALLED_SHOP, ...TWO_QUOTED].filter((line) => !line.includes("?")).entries()) {
      const business = await startBusiness(store as never, `rule-stated-look-${index}`, said);
      if (business.ok) assert.equal(await confirmed(`rule-stated-look-${index}`, business.business.planId), false, `확정하지 않는다: ${said}`);
    }
  });

  await rule("6c) 절차 말을 뺀 글은 절차 말에서 남은 부호 · 빈칸으로 시작하지 않는다 — 절차 말을 붙인 말 = 이야기만 넣은 말(이름 · 짐작 전체) · 표의 모든 맺는 말 꼴 × 뒤 부호 × 이야기", async () => {
    // 2026-12-24 네 번째 독립 대조 FAIL: "새 사업을 시작하려고 합니다. 분당에서 꽃집을 열려고 해요" → 임시 이름 '. 분당에서 꽃집을 열려고 해요'(main 은 멀쩡)
    //   통째 틀에는 '하려고 합니다'가 없고 앞말 틀에는 있어서, 문장이 통째로 빠지지 않고 앞말만 잘려 마침표가 남았다 — 맺는 말 목록이 두 틀에 따로 적혀 있었다.
    //   구조: 맺는 말은 표 한 줄(procedureEndings)을 두 틀이 같이 읽고, 앞말을 뺀 문장에 부호 · 빈칸만 남으면 그 문장을 통째로 뺀다.
    const { estimateIntake } = await import("../lib/plan-builder/intake-estimate");
    const { draftNameFromIdea } = await import("../lib/plan-builder/intake-core");
    const rules = await (await import("../lib/plan-builder/kind-rules")).loadKindRules();
    const without = reader!.withoutProcedure;
    // 값 — 대조가 짚은 네 문장: 뺀 글 · 임시 이름 · 짐작 · 사업을 만드는 길의 이름이 이야기만 넣은 것과 같다
    const FOUND: Array<[string, string]> = [
      ["새 사업을 시작하려고 합니다. 분당에서 꽃집을 열려고 해요", "분당에서 꽃집을 열려고 해요"],
      ["새 사업을 하려고 합니다. 동네 사람들을 도와주는 일이에요", "동네 사람들을 도와주는 일이에요"],
      ["새로운 사업을 시작하려고 합니다. 카페를 열고 싶습니다", "카페를 열고 싶습니다"],
      ["새 사업으로 시작하려고 합니다! 세탁소예요", "세탁소예요"],
    ];
    for (const [index, [said, story]] of FOUND.entries()) {
      assert.equal(without(said), story, said);
      assert.equal(draftNameFromIdea(said), draftNameFromIdea(story), said);
      assert.deepEqual(estimateIntake(said, undefined, rules), estimateIntake(story, undefined, rules), said);
      const led = await start(`rule-stated-left-${index}`, said), plain = await start(`rule-stated-left-plain-${index}`, story);
      assert.equal(led.title, plain.title, `절차 말을 붙인 말의 이름: ${led.title} · 이야기만 넣은 말의 이름: ${plain.title}`);
      assert.equal(guessed(led), guessed(plain), said);
      assert.ok(/^[\p{L}\p{N}]/u.test(led.title), `이름이 글자로 시작하지 않는다: ${led.title}`);
    }
    // 표 — 맺는 말은 한 줄에만 적혀 있고, 두 틀은 그 줄을 읽는 자리({endings})만 갖는다(틀에 맺는 말을 따로 적지 않는다)
    const endings = list("procedureEndings"), templates = [...list("procedure"), ...list("procedureLead")];
    assert.ok(endings.length >= 10, `맺는 말 수: ${endings.length}`);
    assert.ok(list("procedure").every((source) => source.includes("{endings}")), "통째 틀이 맺는 말 줄을 읽는다");
    assert.ok(list("procedureLead").filter((source) => source.includes("{endings}")).length >= 2, "앞말 틀이 맺는 말 줄을 읽는다");
    const bare = (text: string) => text.replace(/\\s\*|\s/g, "");
    for (const ending of endings) for (const source of templates) assert.ok(!bare(source).includes(bare(ending)), `틀에 맺는 말이 따로 적혀 있다: ${ending} · ${source}`);
    // 성질 — 절차 말(앞머리 × 표의 맺는 말 전부) × 뒤 부호 × 이야기
    const STEMS = ["새 사업으로 시작", "새 사업을 시작", "새 사업으로 ", "새 사업을 ", "새 사업 ", "새로운 사업을 시작", "새로운 사업으로 새로 시작", "다른 사업으로 진행", "새로 시작", "새로 ", "새롭게 다시 시작", "처음부터 다시 ", "네, 새 사업으로 ", "그럼 새로 시작", "이제 새로운 사업을 "];
    const HEADS = [...STEMS.flatMap((stem) => endings.map((ending) => `${stem}${ending}`)), "새 사업으로", "새로운 사업으로", "네 새 사업으로"];
    const SEPARATORS = [". ", "! ", ", ", " ", "\n", ".", "!", ",", " . ", ".. ", "!! ", ".\n\n", " , "];
    // 이야기 — 절차 말이 없는 글(withoutProcedure 가 그대로 두는 글). '새 …'로 시작하는 진짜 사업 이야기도 넣는다
    //   ('시작할게요 반찬가게예요'는 여기 넣지 않는다 — 맺는 말 없는 앞말 '새 사업으로' 뒤에 붙이면 그 글이 곧 '새 사업으로 시작할게요' + 이야기라 가를 수 없다. 혼자일 때 그대로인 것은 아래 값으로 잠근다)
    const STORIES = ["분당에서 꽃집을 열려고 해요", "동네 사람들을 도와주는 일이에요", "카페를 열고 싶습니다", "세탁소예요", "대전 둔산동 아파트에서 초등 수학 공부방을 하려고 해요. 주말에만 해요", "새 사업은 중고차 수출이에요", "새 가게를 하나 더 내려고 해요", "새로 시작하는 사람들을 위한 요가 수업을 해요", "반찬가게예요. 시작할게요"];
    const plain = new Map(STORIES.map((story) => [story, { name: draftNameFromIdea(story), guess: estimateIntake(story, undefined, rules) }] as const));
    let count = 0;
    for (const story of STORIES) {
      assert.equal(without(story), story, `절차 말이 없는 글은 그대로: ${story}`);
      for (const head of HEADS) for (const separator of SEPARATORS) {
        const said = `${head}${separator}${story}`, talk = without(said);
        assert.ok(/^[\p{L}\p{N}]/u.test(talk), `뺀 글이 부호 · 빈칸으로 시작한다: ${JSON.stringify(said)} → ${JSON.stringify(talk)}`);
        assert.equal(talk, story, `절차 말만 빠진다: ${JSON.stringify(said)} → ${JSON.stringify(talk)}`);
        assert.equal(draftNameFromIdea(said), plain.get(story)!.name, `임시 이름: ${JSON.stringify(said)}`);
        assert.deepEqual(estimateIntake(said, undefined, rules), plain.get(story)!.guess, `짐작: ${JSON.stringify(said)}`);
        count++;
      }
      // 통째로만 절차 말인 꼴(새 사업이에요 · 새 사업입니다)도 문장이 끝나면 같다
      for (const whole of list("procedureWholeEndings")) for (const separator of [". ", "! ", "\n"]) {
        const said = `새 사업${whole}${separator}${story}`;
        assert.equal(without(said), story, JSON.stringify(said));
        assert.equal(draftNameFromIdea(said), plain.get(story)!.name, JSON.stringify(said));
        assert.deepEqual(estimateIntake(said, undefined, rules), plain.get(story)!.guess, JSON.stringify(said));
        count++;
      }
      // 붙여 쓴 말(절차 말 바로 뒤에 글자)은 절차 말로 보지 않는다 — 글 그대로(부호로 시작하지 않는다)
      for (const head of HEADS) assert.ok(/^[\p{L}\p{N}]/u.test(without(`${head}${story}`)), `${head}${story}`);
    }
    assert.ok(count > 20000, `조합 수: ${count}`);
    // 절차 말만 있는 글은 남는 글이 없어 그대로 — 부호가 달라붙지 않는다
    for (const head of HEADS) for (const tail of ["", ".", "!", ". "]) assert.equal(without(`${head}${tail}`), `${head}${tail}`, `${head}${tail}`);
    // 진짜 사업 내용은 한 글자도 안 빠진다(앞의 '새로운 사업으로'만 빠지고 사업 내용은 그대로)
    for (const said of ["새 사업은 중고차 수출이에요", "새 가게를 하나 더 내려고 해요", "새로 시작하는 사람들을 위한 요가 수업을 해요", "시작할게요 반찬가게예요", "새 사업을 하려고 합니다만 아직 고민이에요", "새로 시작하려고 합니다만 꽃집이 좋을까요"]) assert.equal(without(said), said, said);
    assert.equal(without("새로운 사업으로 앵무새 분양을 하려고 해요"), "앵무새 분양을 하려고 해요");
  });

  await rule("6b) 지금 하고 있는 가게의 이름('○○'(이)라는 가게를 하고 있어요)은 새 사업 이름이 되지 않는다 — 확정 아님 · 이름 · 업종 짐작이 main 과 같다(이 PR 이 붙인 두 손잡이가 모두 그 글을 그대로 둔다)", async () => {
    const { estimateIntake } = await import("../lib/plan-builder/intake-estimate");
    const rules = await (await import("../lib/plan-builder/kind-rules")).loadKindRules();
    for (const [index, item] of RUNNING.entries()) {
      const owner = `rule-stated-running-${index}`, business = await start(owner, item.said);
      assert.equal(await confirmed(owner, business.planId), false, `확정하지 않는다: ${item.said}`);
      if (item.title) assert.equal(business.title, item.title, item.said);
      // main 과 다른 길은 둘뿐이다 — 이름 읽기 · 절차 말 빼기. 이름 읽기는 이 글에서 아무것도 안 하고, 절차 말 빼기는 절차 말 문장만 뺀다(없으면 글 그대로 = main 의 짐작)
      assert.equal(statedBusinessName(item.said), null, item.said);
      const talk = reader!.withoutProcedure(item.said);
      assert.equal(talk, item.said.startsWith(PROCEDURE) ? item.said.slice(PROCEDURE.length).trim() : item.said, item.said);
      const plain = await start(`rule-stated-running-plain-${index}`, talk);
      assert.equal(business.title, plain.title, `절차 말을 붙인 말의 이름: ${business.title} · 뺀 말의 이름: ${plain.title}`);
      assert.equal(guessed(business), guessed(plain), item.said);
      // 업종은 새로 하려는 사업 쪽 — 따옴표 구절을 지운 글의 업종과 같다(이름 속 낱말에서 나온 것이 아니다)
      const kind = (said: string) => { const found = estimateIntake(said, undefined, rules); return `${found.word}/${found.ksic}`; };
      assert.equal(kind(item.said), kind(talk), item.said);
    }
  });

  await rule("7) 이름을 따옴표로 댄 문장의 업종 짐작(종류 · 분류 코드 · 채운 답)은 이름 읽기를 끈 것과 같다 — 짐작하는 길은 이름 읽기를 부르지 않는다(구조) · 이름을 댄 글은 한 글자도 안 빠진 채 짐작으로 간다(성질) · main 에서 잰 값 그대로(값)", async () => {
    const { estimateIntake } = await import("../lib/plan-builder/intake-estimate");
    const rules = await (await import("../lib/plan-builder/kind-rules")).loadKindRules();
    // (구조) 이름 읽기 모듈이 내보내는 것은 둘뿐이고, lib · app 에서 이름 읽기(statedBusinessName)를 가져오는 곳은 사업을 만드는 저장 길(intake-service) 하나다.
    //   짐작하는 길(intake-estimate · intake-core)이 가져오는 것은 withoutProcedure 뿐이고, withoutProcedure 는 이름 읽기를 부르지 않는다 → 이름 읽기가 있든 없든 짐작은 같다
    const bare = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const module = bare("lib/plan-builder/stated-name.ts");
    assert.deepEqual([...module.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)].map((found) => found[1]).sort(), ["statedBusinessName", "withoutProcedure"], "이름 읽기 모듈이 내보내는 것");
    assert.ok(!/^export\s*(?:\{|\*|default)/m.test(module), "다른 꼴의 내보내기 없음");
    const procedure = module.slice(module.indexOf("export function withoutProcedure"));
    assert.ok(procedure.length > 0 && !/\b(?:read|readSentence|statedBusinessName|quoted|validName)\(/.test(procedure), "절차 말 빼기는 이름 읽기를 부르지 않는다");
    const tree = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? (entry.name === "node_modules" ? [] : tree(`${dir}/${entry.name}`)) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
    const users: Record<string, string[]> = {};
    for (const path of [...tree("lib"), ...tree("app")]) {
      if (path === "lib/plan-builder/stated-name.ts") continue;
      const code = bare(path);
      if (!/stated-name["']/.test(code)) continue;
      const imports = [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][^"']*stated-name["']/g)].flatMap((found) => found[1]!.split(",").map((name) => name.trim()).filter(Boolean));
      assert.ok(imports.length && !/import\s*\*|import\(|require\(/.test(code.split("\n").filter((line) => line.includes("stated-name")).join("\n")), `이름을 적어 가져온다: ${path}`);
      users[path] = imports.sort();
    }
    assert.deepEqual(users, { "lib/plan-builder/intake-core.ts": ["withoutProcedure"], "lib/plan-builder/intake-estimate.ts": ["withoutProcedure"], "lib/plan-builder/intake-service.ts": ["statedBusinessName"] }, `이름 읽기 모듈을 쓰는 곳: ${JSON.stringify(users)}`);
    assert.ok(!/statedBusinessName/.test(bare("lib/plan-builder/intake-estimate.ts")) && !/statedBusinessName/.test(bare("lib/plan-builder/intake-core.ts")), "짐작하는 길에 이름 읽기 없음");

    // (성질) 이름(업종 낱말이 든 것 포함) × 뒤 문장 × 이름표 틀 × 앞뒤 순서 — 이름이 읽히는 글인데도 짐작으로 가는 글은 손님 글 그대로다(절차 말 빼기가 한 글자도 안 뺀다 = 이름 읽기가 없는 main 이 보는 글).
    //   절차 말을 앞에 붙이면 그 절차 말만 빠진다(짐작 전체 — 종류 · 코드 · 채운 답 — 가 붙이지 않은 글과 같다). 업종을 이미 고른 때도 같다.
    const NAMES = ["하루 수학", "달빛 가죽", "우주 보드게임", "소소 카페", "행복 떡", "민수네 떡볶이", "책방 오늘", "리틀 영어", "바른 피아노", "댕댕 애견", "꽃담", "아이스24", "말끔 입주청소", "바삭한 치킨", "달콤공방", "콩이네 미용실", "불티 떡볶이", "숨 필라테스", "초록 반찬", "하늘 네일", "모퉁이 빵집", "토이", "멍멍이", "오늘 세탁"];
    const TAILS = ["대전에서 학원을 열려고 해요", "성수동에서 공방을 열려고 해요", "대학가에 카페를 열려고 해요", "무인으로 하려고 해요", "무인 가게를 하려고 해요", "카페 옆 상가에서 열어요", "학원 건물 2층이에요", "동네에서 작게 시작해요", "분당 정자동에서 꽃집을 열려고 해요", "온라인으로 팔려고 해요", "배달만 하려고 해요", "아파트 단지 상가에 열어요", "초등학생을 가르치려고 해요", "부업으로 주말에만 해요", "손님은 주로 직장인이에요", ""];
    const NAMINGS = [(name: string) => `가게 이름은 '${name}'이에요.`, (name: string) => `상호는 "${name}"입니다.`, (name: string) => `브랜드 이름은 「${name}」로 정했어요.`];
    let count = 0;
    for (const name of NAMES) for (const tail of TAILS) for (const naming of NAMINGS) for (const first of [true, false]) {
      if (!tail && !first) continue;
      const said = first ? `${naming(name)} ${tail}`.trim() : `${tail}. ${naming(name)}`;
      assert.equal(statedBusinessName(said), name, said);
      assert.equal(reader!.withoutProcedure(said), said, `짐작으로 가는 글이 손님 글과 다르다: ${said}`);
      assert.equal(reader!.withoutProcedure(`${PROCEDURE} ${said}`), said, `절차 말만 빠진다: ${said}`);
      for (const chosen of [undefined, "education"] as const) assert.deepEqual(estimateIntake(`${PROCEDURE} ${said}`, chosen, rules), estimateIntake(said, chosen, rules), `절차 말이 짐작을 바꿨다: ${said}`);
      count++;
    }
    assert.ok(count > 2000, `조합 수: ${count}`);

    // (값) main(이름 읽기가 없는 코드)에서 잰 값 — 세 번째 독립 대조가 든 여덟 문장과 예전 7 · 7b 의 문장들. 이름 속 낱말과 뒤 문장의 낱말이 함께 종류를 정한다
    const kind = (said: string) => { const found = estimateIntake(said, undefined, rules); return `${found.sector} · ${found.word}/${found.ksic}`; };
    const MEASURED: Array<[string, string]> = [
      ["새 사업으로 시작할게요. 가게 이름은 '하루 수학'이에요. 대전에서 학원을 열려고 해요", "education · 수학학원/85501"],
      ["가게 이름은 '달빛 가죽'이에요. 성수동에서 공방을 열려고 해요", "manufacturing · 가죽공방/15121"],
      ["가게 이름은 '우주 보드게임'이에요. 대학가에 카페를 열려고 해요", "space_hospitality · 보드게임카페/91229"],
      ["무인으로 하려고 해요. 가게 이름은 '소소 카페'예요", "food_beverage · 무인카페/56221"],
      ["가게 이름은 '리틀 영어'예요. 학원을 열려고 해요", "education · 영어학원/85631"],
      ["가게 이름은 '바른 피아노'예요. 학원을 열려고 해요", "education · 피아노학원/85621"],
      ["가게 이름은 '댕댕 애견'이에요. 카페를 열려고 해요", "food_beverage · 애견카페/56221"],
      ["가게 이름은 '행복 떡'이에요. 무인 가게를 하려고 해요", "food_beverage · 떡가게/10601"],
      // 예전 7b 의 문장 — 이름에만 업종 단서가 있고 뒤 문장은 곳만 말한다(값은 예전과 같다)
      ["가게 이름은 '민수네 떡볶이'예요. 카페 옆 상가에서 열어요", "food_beverage · 떡볶이/56191"],
      ["가게 이름은 '바삭한 치킨'이에요. 카페 옆에 열어요", "food_beverage · 치킨/56162"],
      ["가게 이름은 '말끔 입주청소'예요. 학원 건물 2층이에요", "local_service · 입주청소/74211"],
      ["가게 이름은 '책방 오늘'이에요. 동네에서 열려고 해요", "retail_commerce · 책방/47611"],
      // 예전 7 이 '남은 글 쪽 업종'을 요구하던 문장 — main 과 같은 값(이 문장은 예전 7 때와 값이 같다: 애견미용)
      ["새 사업으로 시작할게요. 가게 이름은 '콩이네 미용실'이에요. 소형견 전문 애견미용실을 하려고 해요.", "local_service · 애견미용/null"],
    ];
    for (const [said, expected] of MEASURED) { assert.ok(statedBusinessName(said), said); assert.equal(kind(said), expected, said); }
    // 읽지 않은 말(따옴표 없음)도 글 전체에서 찾은 업종 그대로
    assert.equal(statedBusinessName("가게 이름은 프랜차이즈 치킨집이에요. 카페 옆에 열어요"), null);
    assert.ok(kind("가게 이름은 프랜차이즈 치킨집이에요. 카페 옆에 열어요").includes("치킨"), kind("가게 이름은 프랜차이즈 치킨집이에요. 카페 옆에 열어요"));
    // 사업을 만드는 길에서도 — 여덟 문장 모두 이름은 손님이 댄 이름으로 확정되고(이름 읽기), 짐작 줄은 절차 말을 붙이든 빼든 같다(짐작에 닿는 것은 절차 말 빼기뿐)
    for (const [index, [said]] of MEASURED.slice(0, 8).entries()) {
      const body = said.startsWith(PROCEDURE) ? said.slice(PROCEDURE.length).trim() : said, name = statedBusinessName(said)!;
      const plain = await start(`rule-stated-kind-plain-${index}`, body), led = await start(`rule-stated-kind-led-${index}`, `${PROCEDURE} ${body}`);
      assert.equal(plain.title, name, said); assert.equal(led.title, name, said);
      assert.equal(await confirmed(`rule-stated-kind-plain-${index}`, plain.planId), true, said);
      assert.equal(guessed(led), guessed(plain), `절차 말이 짐작을 바꿨다: ${said}`);
    }
  });

  await rule("8) 읽는 코드에 우리말 낱말 없음(표 한 곳) · 자율 대화가 사업을 만드는 곳은 startBusiness 하나", () => {
    const code = read("lib/plan-builder/stated-name.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/가-힣/g, "");
    assert.equal(code.match(/[가-힣]+/g), null, `코드에 적힌 우리말: ${code.match(/[가-힣]+/g)?.slice(0, 5).join(" · ")}`);
    assert.ok(code.includes("data/talk/stated-name.json"), "표를 읽는다");
    const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
    const starters = [...walk("lib/talk"), ...walk("app/api/talk")].filter((path) => /action:\s*"start"/.test(read(path)));
    assert.deepEqual(starters, ["lib/talk/business.ts"], `사업을 만드는 곳: ${starters.join(", ")}`);
    assert.ok(/statedBusinessName\(/.test(read("lib/plan-builder/intake-service.ts")), "사업을 만드는 저장 길(start)이 이름을 읽는다");
  });

  console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
  process.exitCode = failures.length ? 1 : 0;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
