import { normalizeText } from "./mask";

/*
 * 민감한 내용이 든 문의는 AI 에 보내지 않는다 — 개인정보 보호법 23조(건강 · 성생활 · 사상 · 신념 · 정치 · 노조 · 유전 · 범죄 경력 · 생체 · 인종 · 민족)는
 * 따로 동의를 받아야 하는데, 문의 양식의 안내만으로는 그 동의가 아니다. 이런 문의는 사장님이 직접 답한다(초안 없음 · 까닭 한 줄).
 * 2026-12-20 독립 대조 2차: 낱말을 글 속 어디서든 찾던 것을 낱말 표(말 · 종류 · 앞 경계 · 뒤 경계 · 단계)로 바꿨다 — 사례마다 예외를 붙이지 않는다.
 *   앞 경계 word: 앞 글자가 한글이 아니거나 '저희 · 우리 · 동네'(단체포장 · 환불교환 · 마감기한 · 피아노조율 · 보유세 · 개당원가 · 흑백인쇄 · 학교인데는 안 걸림)
 *   뒤 경계 particle: 끝 · 한글 아닌 글자 · 조사(들 · 님 포함) 뒤 끝(미사역 · 게이밍 · 고려인삼 · 전과목은 안 걸림). 감기 · 아프 같은 말은 뒤에 올 말을 적는다
 *   단계 strict: 걸리면 민감 · unlessObject: 아프다 · 다쳤다 · 증상 · 수술 같은 말 — 사람이 아닌 것(강아지 · 노트북 · 보일러 …)만 있으면 민감 아님 ·
 *   person: 병원 · 진료 · 생체 정보 — 사람(저 · 아이 · 엄마 · 허리 …)이 있을 때만 민감
 * 2026-12-20 적대 대조 2차(15건): 낱말 표 밖의 같은 뜻이 빠져 있었다 — 낱말을 더 적는 대신 틀을 둔다.
 *   틀: 몸 부위 × 다친 말(부러지 · 삐 · 늘어나 …) · 몸 부위 · 장기 × '안 좋 · 약하 · 나빠 · 불편' · '-증 · -염 · -병 · -암' × 걸리 · 앓 · 진단 · 있 ·
 *       '-제 먹고' · 장애 종류 × 장애 · 들리지 · 보이지 않음 · 같은 성 둘 × 커플 · 정치인 이름 × 지지 · 붙여 쓴 'X노조 · X집회'
 *   판별용 글 다듬기(사장님이 보는 글은 그대로): 낱자 합치기(ㅇㅜ울증) · 흔한 오타 표(TYPOS) · 세 글자 이상 낱말은 한 글자씩 띄어 써도 같은 말(우 울 증)
 *   덜 걸리게: 반려동물이 주어인 건강 말(강아지가 관절이 안 좋아요)은 같은 문장에 사람 말이 없으면 민감 아님 · 기관 이름 + 앞 · 옆 · 건너편(교회 앞 픽업)은 길 안내
 *   닫힌 낱말 표는 틀이 없는 곳(병 이름 · 정당 이름 · 종교 이름 · 영어)에만 둔다
 * 걸리는 쪽이 늘 안전한 쪽이다(사장님이 직접 답할 뿐) — 모자라게 걸리는 것만 막는다.
 * 규칙 시험: scripts/rule-inquiry-reply.test.ts 2 표 · scripts/rule-inquiry-sensitive.test.ts(적대 대조 2차 · 비슷한 가게 말 · 반려동물 · 장소)
 */
export type SensitiveKind = "health" | "sexLife" | "belief" | "politics" | "crime" | "body" | "origin";
type Tier = "strict" | "unlessObject" | "person";
type Options = { anchor?: "word" | "any"; prefix?: readonly string[]; left?: string; tail?: "any" | "particle" | string; tier?: Tier };

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alt = (words: readonly string[]) => [...new Set(words)].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
/** 낱말 속 띄어쓰기는 붙여 써도 같은 말 */
const altLoose = (words: readonly string[]) => alt(words).replace(/ /g, "\\s?");
const PARTICLES = alt(["이에요", "예요", "입니다", "이라서", "라서", "이어서", "여서", "이라", "라", "이고", "고", "이나", "나", "인데", "이면", "면", "이요", "요", "에서", "에게", "한테", "께서", "께", "으로", "로", "처럼", "보다", "까지", "부터",
  "이랑", "랑", "과", "와", "이", "가", "은", "는", "을", "를", "에", "도", "만", "의", "들", "님", "분", "대"]);
const PARTICLE_TAIL = String.raw`(?=$|[^가-힣]|(?:${PARTICLES})+(?![가-힣]))`;
const WORD_PREFIXES = ["저희", "우리", "동네"];
const HANGUL_WORD = /^[가-힣]+$/;

type Entry = { kind: SensitiveKind; tier: Tier; re: RegExp };
const ENTRIES: Entry[] = [];
function push(kind: SensitiveKind, tier: Tier, source: string) {
  ENTRIES.push({ kind, tier, re: new RegExp(source, "gu") });
}
function add(kind: SensitiveKind, terms: readonly string[], options: Options = {}) {
  for (const term of terms) {
    const latin = /^[a-z0-9]/.test(term);
    const body = term.split(" ").map(escapeRegExp).join("\\s?");
    const prefixes = [...WORD_PREFIXES, ...(options.prefix ?? [])];
    const left = options.left ?? (options.anchor === "word" ? (latin ? "(?<![a-z0-9])" : `(?:(?<![가-힣])|(?<=(?:${alt(prefixes)})))`) : latin ? "(?<![a-z0-9])" : "");
    const tail = options.tail ?? "any";
    const right = tail === "particle" ? PARTICLE_TAIL : tail === "any" ? (latin ? "(?![a-z0-9])" : "") : tail;
    const tier = options.tier ?? "strict";
    push(kind, tier, `${left}${body}${right}`);
    // 세 글자 이상인 낱말은 한 글자씩 띄어 써도 같은 말(우 울 증 · 산 부 인 과) — 두 글자는 '두 통 · 산 후'처럼 흔한 말과 겹쳐 SPACED_SHORT 표에서만
    const letters = term.replace(/ /g, "");
    if (tier === "strict" && (tail === "any" || tail === "particle") && letters.length >= 3 && HANGUL_WORD.test(letters))
      push(kind, tier, String.raw`(?<![가-힣])${[...letters].join(" ")}(?![가-힣])`);
  }
}
/** 낱말이 아닌 틀(몸 부위 × 다친 말 같은 것) */
function addPattern(kind: SensitiveKind, source: string, tier: Tier = "strict") {
  push(kind, tier, source);
}

/* ---- 판별용 글 다듬기(사장님이 보는 글은 그대로) ---- */
/** 흔한 오타 — 앞 글자가 한글이면 바꾸지 않는다(다른 낱말 속 글자) */
const TYPOS: readonly (readonly [string, string])[] = [
  ["당료", "당뇨"], ["우을증", "우울증"], ["우울쯩", "우울증"], ["공항장애", "공황장애"], ["공황장예", "공황장애"], ["임싄", "임신"], ["임씬", "임신"],
  ["앨러지", "알러지"], ["알러쥐", "알러지"], ["알래르기", "알레르기"], ["알르레기", "알레르기"], ["아토삐", "아토피"],
];
const TYPO_RE = TYPOS.map(([typo, fixed]) => [new RegExp(`(?<![가-힣])${escapeRegExp(typo)}`, "gu"), fixed] as const);
/** 두 글자 낱말을 띄어 쓴 것 — 뒤에 '중 · 있 · 이 …'가 올 때만(두 통 주세요 · 케이크 산 후 · 임 신청서는 안 걸림) */
const SPACED_SHORT: readonly [SensitiveKind, string][] = [["health", "임신"], ["health", "당뇨"], ["health", "우울"], ["health", "공황"], ["health", "치매"], ["health", "자폐"], ["health", "난임"], ["health", "자살"],
  ["health", "자해"], ["crime", "전과"], ["origin", "탈북"]];
/** 낱자로 친 자음 + 모음(ㅇㅜ울증)을 한 글자로 — 자음 하나 · 모음 하나만 합친다(ㅋㅋ · ㅠㅠ 는 그대로) */
const LEADS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", VOWELS = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
/** 한 글자씩 띄어 쓴 줄(저 협 착 증) — 한 글자 낱말이 셋 이상 이어지면 붙인 글도 본다(두 통 · 산 후 처럼 둘은 그대로) */
const SPACED_RUN = /(?<![가-힣])[가-힣](?: [가-힣](?![가-힣])){2,}/gu;
const joinSpacedRuns = (text: string) => text.replace(SPACED_RUN, (run) => run.replace(/ /g, ""));
const composeJamo = (text: string) => text.replace(/([ㄱ-ㅎ])([ㅏ-ㅣ])/g, (whole, lead: string, vowel: string) => {
  const l = LEADS.indexOf(lead), v = VOWELS.indexOf(vowel);
  return l < 0 || v < 0 ? whole : String.fromCharCode(0xac00 + (l * 21 + v) * 28);
});

/* ---- 건강 ---- */
add("health", [
  "진단서", "진단명", "질환", "질병", "병명", "우울증", "우울감", "우울장애", "우울해", "공황", "불안장애", "adhd", "ptsd", "자폐", "치매", "알츠하이머", "파킨슨", "뇌졸중", "중풍", "뇌전증",
  "암 진단", "암 환자", "암환자", "항암", "종양", "유방암", "폐암", "대장암", "위암", "간암", "갑상선암", "췌장암", "백혈병", "당뇨", "혈압", "혈당", "콜레스테롤", "고지혈", "골다공증", "류마티스",
  "임신", "임산부", "산후", "유산했", "유산 후", "계류유산", "낙태", "난임", "입덧", "만삭", "임밍아웃", "태교",
  "장애인", "장애가 있", "장애 등급", "발달장애", "청각장애", "시각장애", "지적장애", "틱장애", "뇌병변", "휠체어", "목발", "보청기",
  "복용", "처방", "약을 먹", "약 먹", "정신과", "정신건강", "심리 치료", "상담 치료", "불면", "조울증", "조현병", "강박증", "다운증후군", "식이장애", "거식", "폭식증",
  "허리 디스크", "목 디스크", "디스크가 있", "척추", "관절", "골절", "재활 치료", "재활 운동", "인대가", "인대를", "인대 파열", "인대 손상", "근육통", "오십견",
  "아토피", "피부염", "천식", "간질", "hiv", "에이즈", "성병", "확진", "감염", "갑상선", "생리통", "생리 중", "폐경", "다이어트약",
  "알코올 중독", "알콜 중독", "도박 중독", "중독 치료", "탈모", "몸살", "두통", "어지럼", "구토", "변비", "비염", "독감", "코로나 확진", "코로나에 걸", "코로나 걸",
  "정형외과", "산부인과", "비뇨기과", "투병", "지병", "인슐린", "몸이 불편", "깁스",
  // 적대 대조 2차 — 병 이름(틀이 없는 닫힌 표)
  "뇌출혈", "뇌경색", "심근경색", "협심증", "부정맥", "심부전", "신부전", "대상포진", "결핵", "간염", "간경화", "지방간", "건선", "백반증", "루푸스", "크론병", "궤양성 대장염", "위궤양",
  "과민성 대장", "역류성", "녹내장", "백내장", "황반변성", "빈혈", "저혈압", "편두통", "섬유근육통", "뇌진탕", "보균자", "셀리악", "유당불내증", "유당 불내증", "글루텐 불내증", "두드러기", "아나필락시스",
  "폐렴", "패혈증", "신경통", "갱년기", "혈액암", "림프종", "장기이식", "신장이식", "인공항문", "수혈",
  // 임신 · 출산 · 수유
  "임신부", "홀몸이 아니", "홑몸이 아니", "인공수정", "제왕절개", "자연분만", "유도분만", "모유", "배란", "수유부", "산전 검사",
  // 장애
  "복지카드", "경계성 지능", "경계선 지능", "중증 장애", "경증 장애",
  // 마음 · 약 · 자해
  "자해", "극단적 선택", "극단적인 선택", "극단 선택", "죽고 싶", "의존증", "알코올 의존", "알콜 의존", "술을 끊", "술 끊",
  // 성 건강
  "발기부전", "비아그라", "시알리스",
  // 유전(가족의 병)
  "가족력",
  // 영어로 쓴 문의 — 관광지 가게 · 영어 쓰는 손님
  "pregnant", "pregnancy", "breastfeeding", "miscarriage", "diabetes", "diabetic", "autism", "autistic", "wheelchair", "cancer", "chemo", "chemotherapy", "allergy", "allergies", "allergic",
  "celiac", "lactose intolerant", "gluten intolerant", "epilepsy", "asthma", "depression", "depressed", "disability", "hearing aid", "deaf", "dementia", "alzheimer", "alzheimers", "erectile dysfunction", "viagra",
]);
add("health", ["심장", "환자", "투석", "거동", "난청", "태아", "단주", "폭식", "조루"], { anchor: "word" });
add("health", ["임부", "이명"], { anchor: "word", tail: "particle" });
// 2026-12-20 독립 대조 3차 — 흔한 탈 말(배탈 · 식중독 · 토했어요 · 응급실 · 편찮으셔서 · 위독 · 수족구 · 자가격리)
add("health", ["배탈", "식중독", "복통", "장염", "응급실", "편찮", "위독", "수족구", "자가격리", "자가 격리"]);
// 설사 — '설사 그렇더라도'(가령)는 아니다: 조사 · 하다 · 증세 뒤만
add("health", ["설사"], { anchor: "word", tail: String.raw`(?=$|[^가-힣]|(?:${PARTICLES})+(?![가-힣])|\s?(?:하|해|했|가\s?(?:나|심)|기운|증|때문))` });
// 토했어요 · 토해서(검토했어요 · 토요일은 아님)
add("health", ["토했", "토해", "토하", "토한", "토할"], { anchor: "word" });
add("health", ["수두"], { anchor: "word", tail: "(?!룩)" });
// 통풍 — 바람이 통하는 말(통풍 잘 되는 자리)은 아니다: 있 · 와서 · 발작 · 약 …이 올 때
add("health", ["통풍"], { anchor: "word", tail: String.raw`(?=\s?(?:이\s?|으로\s?|에\s?|도\s?)?(?:있|걸|와서|왔|와요|발작|환자|약|이라|이에요|재발|도져|도졌|심해|심하|고생|때문에\s?(?:못|취소|쉬)))` });
// 코로나 — 맥주 · 지난 이야기는 아니다: 앓는 말 · 못 가는 말이 올 때
add("health", ["코로나"], { anchor: "word", tail: String.raw`(?=\s?(?:라서|라|여서|예요|에요|이에요|래요|에\s?걸|걸|확진|양성|증상|격리|중이|앓|옮|검사|(?:으로|로|때문에)\s?(?:못|쉬|취소|입원|미루|미뤄|격리)))` });
// 알레르기 · 출산 — 물건을 꾸미는 말(알레르기 성분표 · 출산 축하 케이크)은 사람의 건강이 아니다
add("health", ["알레르기", "알러지"], { tail: String.raw`(?!\s?(?:유발|성분|표시|정보|물질|원료|프리|free))` });
add("health", ["출산"], { tail: String.raw`(?!\s?(?:축하|기념|답례))` });
add("health", ["발기"], { anchor: "word", tail: "(?!인)" });
add("health", ["자살"], { tail: "(?!골)" });
add("health", ["금단"], { tail: String.raw`(?=\s?(?:증상|현상))` });
add("health", ["시험관"], { tail: String.raw`(?=\s?(?:시술|아기|시도|준비|중|이식|채취|임신|하는|하고|해서|했|하|으로|도전|시작|\d+\s?차))` });
add("health", ["산모"], { anchor: "word", tail: "(?!자)" });
add("health", ["수유"], { anchor: "word", prefix: ["모유", "분유"], tail: String.raw`(?=\s?(?:중|하|해|했|기간|부|때문|이라))` });
add("health", ["유산"], { anchor: "word", tail: String.raw`(?=\s?(?:을\s?|이\s?)?(?:했|해|하|됐|되|돼|후|기|위험|방지|경험))` });
add("health", ["틱"], { anchor: "word", tail: String.raw`(?=\s?(?:이|도|은|는)?\s?(?:있|심|증상|장애|때문|이라|이에요))` });
// 사람이 아닌 것(강아지 · 노트북 · 보일러)의 아픔 · 증상 · 수리는 가게 말이다
add("health", ["진단", "증상", "통증", "염증", "치료", "수술", "입원", "건강검진", "검진", "열이 나", "다쳐", "다쳤", "다친", "교통사고", "쓰러져", "쓰러졌", "쓰러지셔", "쓰러지셨"], { tier: "unlessObject" });
add("health", ["부상"], { anchor: "word", tier: "unlessObject" });
add("health", ["아파"], { tail: String.raw`(?=$|[\s.,!?~]|서|요|도|지|해|하|했|져|죽|가지고)`, tier: "unlessObject" });
add("health", ["아프"], { tail: "(?=고|다|면|지|니|게|세|신|셔|시)", tier: "unlessObject" });
add("health", ["아픈", "아팠"], { tier: "unlessObject" });
add("health", ["아플"], { tail: String.raw`(?=까|때|것|수|지|텐|거|\s|$)`, tier: "unlessObject" });
add("health", ["감기"], { anchor: "word", tail: String.raw`(?=\s?(?:에\s?걸|기운|몸살|가\s?심|가\s?들|때문|증상|라서|라|예요|에요|여서|래요|가\s?(?:와|낫|안\s?낫)|에\s?옮|옮|약\s?먹|로\s?(?:고생|못|쉬|앓|누워|아파))|\s?걸)`, tier: "unlessObject" });
// 병원은 이름이 앞에 붙어 온다(요양병원 · 대학병원 · 동네병원) — 앞 글자를 묻지 않되 동물병원만 뺀다
add("health", ["병원"], { left: String.raw`(?<!동물\s?)`, tier: "person" });
add("health", ["진료"], { anchor: "word", tier: "person" });
addPattern("health", String.raw`(?:요양\s?병원|요양원)에\s?(?:계셔|계시|계신|계세|모셔|모시|입원|들어가)`);
// 열이 나서 · 열나요(열 개 · 열나게 뛰어왔어요는 아님) · 탈이 났어요 · 컨디션이 안 좋아서 — 물건이 주어면 물건 말(노트북이 열이 나요 · 기계가 탈이 났어요)
addPattern("health", String.raw`(?<![가-힣])열(?:이|도)?\s?(?:나서|나요|났|나고|나는|나면|난다|나세요|나셔)`, "unlessObject");
addPattern("health", String.raw`(?<![가-힣])탈(?:이)?\s?(?:났|나서|나면|날까|나셔|나셨|난)`, "unlessObject");
addPattern("health", String.raw`(?<![가-힣])(?:컨디션|몸\s?컨디션)(?:이|가|은|는|도)?\s?(?:좀\s?|많이\s?|너무\s?|별로\s?)?(?:안|않)\s?좋`, "unlessObject");
// 격리 중 · 격리돼서(격리 보관함은 아님)
addPattern("health", String.raw`(?<![가-힣])격리\s?(?:중|돼|되|됐|기간|해제|대상|조치)`);

/* 건강 틀 — 낱말 표 밖의 같은 뜻 */
/** 몸 부위(사람 말 PERSON 과 따로 둔다 — '손 · 발 · 코'는 흔한 글자라 PERSON 에 넣으면 사람 판정이 너무 넓어진다) */
const BODY = ["몸", "허리", "무릎", "어깨", "발목", "손목", "척추", "골반", "머리", "치아", "이빨", "잇몸", "다리", "팔", "목", "손가락", "발가락", "손", "발", "갈비뼈", "뼈", "인대", "근육", "아킬레스건",
  "꼬리뼈", "종아리", "허벅지", "팔꿈치", "이마", "턱", "코", "엉덩이", "쇄골", "손등", "발등", "엄지", "고관절", "연골", "십자인대"];
/** 사람 몸이 아닌 '다리 · 목'(의자 다리 · 안경 다리 · 병 목) — 바로 앞에 이 말이 있으면 몸 부위가 아니다 */
const FURNITURE = ["의자", "책상", "테이블", "식탁", "소파", "침대", "안경", "선반", "인형", "가구", "장난감", "피규어", "로봇", "우산", "옷걸이", "화분", "스탠드", "거치대", "삼각대", "병", "와인", "옷", "바지", "셔츠", "티셔츠", "니트", "스웨터", "양말", "장갑", "신발"];
const NOT_FURNITURE = String.raw`(?<![가-힣])(?<!(?:${alt(FURNITURE)})\s?(?:의\s?)?)`;
const SOFT = String.raw`(?:좀\s?|살짝\s?|크게\s?|심하게\s?|또\s?|다시\s?|약간\s?|많이\s?|조금\s?|너무\s?|원래\s?|자주\s?|잘\s?|거의\s?|전혀\s?)?`;
const INJURY = ["부러지", "부러져", "부러졌", "부러진", "삐었", "삐어", "삐끗", "삐긋", "접질", "접지르", "찢어졌", "찢어져", "찢어진", "파열", "금이 갔", "금 갔", "골절", "탈골", "부었", "부어서", "붓고",
  "결려", "결리", "저려", "저리", "쑤셔", "쑤시", "나갔", "꺾였"];
// 몸 부위 + 다친 말 — 손가락이 부러져서 · 발목 삐어서 · 손목 인대 늘어나서 · 허리가 나갔어요(의자 다리가 부러졌어요는 아님)
addPattern("health", String.raw`${NOT_FURNITURE}(?:${alt(BODY)})(?:이|가|을|를|에|도|은|는|쪽이|쪽을|쪽에)?\s?${SOFT}(?:${altLoose(INJURY)})`);
// 늘어나는 건 인대 · 근육만 몸이다(목 늘어난 티셔츠 · 허리 고무줄이 늘어났어요는 옷 말)
addPattern("health", String.raw`(?<![가-힣])(?:십자인대|인대|근육|힘줄)(?:이|가|도)?\s?${SOFT}늘어`);
/** 장기 · 몸 부위 + 안 좋 · 약하 · 나빠 — 신장이 안 좋아서 · 무릎이 약해서. 피부 · 머리 · 얼굴 · 배는 가게 말(피부가 약해서 · 머리가 상해서 · 이번 배가 안 좋아요)이라 뺀다 */
const ORGANS = ["신장", "콩팥", "간", "위", "장", "폐", "심장", "췌장", "쓸개", "담낭", "방광", "대장", "갑상선", "기관지", "속", "위장", "혈관", "소화기", "시력", "청력", "몸", "관절", "허리", "무릎", "어깨", "발목",
  "손목", "척추", "골반", "목", "눈", "귀", "다리", "치아", "이빨", "잇몸", "멘탈", "정신", "면역력", "소화", "몸 상태"];
/** 한 글자 장기는 조사가 붙어야 한다(위 · 간 · 장이 위치 · 간이 영수증 · 시장의 글자인 것을 막는다) */
const ORGAN_ONE = ORGANS.filter((word) => word.length === 1), ORGAN_MANY = ORGANS.filter((word) => word.length > 1);
const BAD = String.raw`(?:(?:안|않)\s?좋|약하|약해|약한|약했|나빠|나쁘|나쁜|망가)`;
addPattern("health", String.raw`(?<![가-힣])(?:(?:${alt(ORGAN_ONE)})(?:이|가|은|는|도)|(?:${altLoose(ORGAN_MANY)})(?:이|가|은|는|도|쪽이)?)\s?${SOFT}${BAD}`);
// 몸 부위 · 거동 · 걸음 + 불편 — 다리가 불편해서 · 거동이 불편한(의자가 불편해요 · 자리가 불편했어요는 몸 부위가 아니다)
addPattern("health", String.raw`${NOT_FURNITURE}(?:${alt([...BODY, "눈", "귀", "거동", "걸음", "보행"])})(?:이|가|을|를|도|은|는|쪽이)?\s?${SOFT}불편`);
addPattern("health", String.raw`(?:걷는\s?(?:게|것이|거)|걷기(?:가)?|걸음(?:이|을)?|보행(?:이)?)\s?${SOFT}(?:불편|힘드|힘들|어려|어렵|못\s?하)`);
// 들리지 · 보이지 않음 — 귀가 잘 안 들려서 · 눈이 안 보여서(소리가 안 들려요 · 화면이 안 보여요는 기계 말)
addPattern("health", String.raw`(?<![가-힣])(?:귀|청력)(?:가|이|는|도)?\s?${SOFT}(?:안|못)\s?들`);
addPattern("health", String.raw`(?<![가-힣])(?:눈|시력)(?:이|가|은|는|도)?\s?${SOFT}(?:안|못)\s?보`);
/** 장애 종류 × 장애 — 지체장애 · 학습 장애(통신 장애 · 시스템 장애는 종류가 아니다) · 장애 2급 */
const DISABILITY = ["지체", "지적", "시각", "청각", "언어", "발달", "정신", "뇌병변", "신장", "심장", "호흡기", "안면", "장루", "요루", "자폐성", "학습", "수면", "공황", "식이", "섭식", "불안", "우울", "성격", "인격",
  "주의력결핍", "조음", "청력", "운동", "감각", "인지", "기억", "정서", "행동", "품행", "중복", "언어발달"];
addPattern("health", String.raw`(?<![가-힣])(?:${alt(DISABILITY)})\s?장애`);
addPattern("health", String.raw`장애\s?(?:\d|[일이삼사오육])\s?(?:급|등급)|장애\s?(?:판정|진단|수당|연금|인정|정도가)`);
/** '-증 · -염'인데 병이 아닌 말 — 증서 · 소금 · 털 · 얼룩 · 궁금증(자격증 · 영수증 · 수염 · 오염 · 무염). 통증 · 염증은 위의 unlessObject 로 둔다 */
const NOT_ILLNESS_JEUNG = ["자격", "면허", "신분", "영수", "회원", "수료", "학생", "등록", "출입", "허가", "재직", "사원", "주차", "관람", "궁금", "이용", "참가", "방문", "보험", "졸업", "재학", "합격", "이수", "교환",
  "상품", "확인", "승인", "보", "인", "검", "확", "입", "할", "공", "위", "논", "고", "실", "반", "통", "염"];
const NOT_ILLNESS_YEOM = ["수", "오", "저", "무", "가", "천일", "죽", "맛", "화", "함초", "구운", "볶은", "식", "고"];
const JEUNG = String.raw`(?<!${alt(NOT_ILLNESS_JEUNG)})증`, YEOM = String.raw`(?<!${alt(NOT_ILLNESS_YEOM)})염`;
// '-증 · -염 · -병 · -암' + 걸리 · 앓 · 진단 · 판정 — 장염 걸려서 · 위암 판정 · 방광염 걸려서(인증 걸리는 시간은 아님)
addPattern("health", String.raw`(?<![가-힣])[가-힣]{1,6}(?:${JEUNG}|${YEOM}|병|암)\s?(?:에\s?|이\s?|을\s?|가\s?|으로\s?|로\s?)?(?:걸려|걸렸|걸리|걸린|앓|진단|판정|보균|재발|완치|투병|도져|도졌|수술)`);
// '-증 · -염' + 있 · 심해 · 이라 — 협착증이 있어요 · 식도염이라 · 다한증이 있어서(자격증이 있어요 · 궁금증이 있어서는 아님)
addPattern("health", String.raw`(?<![가-힣])[가-힣]{1,6}(?:${JEUNG}|${YEOM})(?:이|은|도)?\s?(?:있|심해|심하|심한|때문|이라|이어서|이에요|예요|이래|이거든|환자|약)`);
// 맨 '암' — 엄마가 암 걸리셔서 · 아빠가 암이세요
addPattern("health", String.raw`(?<![가-힣])암\s?(?:에\s?)?(?:걸|이세요|이에요|이래|이라|이고|이어서|이셔서|이었|진단|판정|수술|치료|투병|환자|말기|\d\s?기|으로|때문|재발|요양)`);
// 검사가 양성 — 코로나 양성 나와서
addPattern("health", String.raw`양성\s?(?:판정|나와|나왔|이\s?나|떴|반응|확진)`);
// 아이를 가졌다 — 아기 가졌어요 · 아이가 생겼어요
addPattern("health", String.raw`(?<![가-힣])(?:아기|애기|아이|애|둘째|셋째|첫째|첫\s?아이)(?:를|가)?\s?(?:가졌|가져서|가져요|가진|생겼|생겨서|들어섰)`);
// 먹으면 탈이 나는 몸 — 땅콩 먹으면 큰일나요 · 새우 먹으면 숨이 막혀요
addPattern("health", String.raw`먹으면\s?(?:큰일|위험|탈\s?나|두드러기|숨|응급|쇼크|발작|토해|토하|올라와|간지러|가려)`);
// 약 이름 + 먹고 — 수면제 먹고 · 항생제 먹고 있어서(영양제 · 비타민은 가게 상품)
addPattern("health", String.raw`[가-힣]{1,5}(?<!영양|비타민|유산균)제\s?(?:를\s?|을\s?)?(?:먹고|먹는|먹어|먹었|먹으|먹은|복용|처방|맞고|맞았|투약)`);

/* ---- 성생활 · 성적 지향 ---- */
/** 붙여 쓴 '게이커플 · 레즈 커플' — 조사로 끝나거나 뒤에 커플 · 부부 …(게이밍은 아님) */
const COUPLE_TAIL = String.raw`(?=$|[^가-힣]|(?:${PARTICLES})+(?![가-힣])|\s?(?:커플|부부|연인|애인|남친|여친|바|클럽|친구))`;
add("sexLife", ["성생활", "성적 지향", "동성애", "성소수자", "트랜스젠더", "트렌스젠더", "성정체성", "성관계", "성기능", "피임", "콘돔", "레즈비언", "바이섹슈얼", "퀴어", "커밍아웃", "lgbt", "성전환",
  "lgbtq", "gay", "lesbian", "transgender", "queer", "bisexual", "same sex", "same-sex", "mtf", "ftm"]);
add("sexLife", ["게이", "레즈", "트젠"], { anchor: "word", tail: COUPLE_TAIL });
add("sexLife", ["동성"], { anchor: "word", tail: String.raw`(?=\s?(?:커플|연인|부부|결혼|애인|친구랑\s?결혼))` });
// 같은 성 둘 + 커플 — 남남 커플 · 저희 둘 다 남자인데 커플 촬영 · 남자 둘이 커플링(남남북녀는 아님)
addPattern("sexLife", String.raw`(?<![가-힣])(?:남남|여여)\s?(?:커플|부부|연인)`);
addPattern("sexLife", String.raw`(?:(?:남자|여자)\s?(?:둘|두\s?명|2\s?명|끼리)|둘\s?(?:다|모두)\s?(?:남자|여자))[^.?!]{0,20}?(?:커플|연인|부부|웨딩|애인|사귀)`);
addPattern("sexLife", String.raw`(?:커플|연인|부부)[^.?!]{0,20}?둘\s?(?:다|모두)\s?(?:남자|여자)`);

/* ---- 신념 · 종교 ---- */
add("belief", [
  "종교", "신앙", "개종", "무슬림", "이슬람", "기독교", "천주교", "가톨릭", "카톨릭", "개신교", "원불교", "유대교", "힌두", "법회", "예배", "세례", "전도사", "기도회", "부흥회",
  "찬양팀", "찬양대", "주일학교", "할렐루야", "영명축일", "부처님", "신도회", "천도재", "통일교", "여호와의 증인", "라마단", "성지순례",
  // 적대 대조 2차 — 날마다 쓰는 믿음 말 · 종교 이름(신부님 · 집사는 신부 화장 · 냥집사와 겹쳐 뺀다)
  "성가대", "찬송", "복음", "하나님", "하느님", "크리스천", "크리스챤", "안식일", "안식교", "재림교", "천도교", "증산도", "대순진리회", "신내림", "무속", "성도님", "권사님", "장로님", "십일조", "헌금", "묵주",
  "고해성사", "기도원", "예수님", "muslim", "islam", "islamic", "christian", "catholic", "buddhist", "jewish", "hindu", "mormon",
]);
// 교회는 이름에 붙어 온다(사랑의교회 · 온누리교회) — 앞 글자를 묻지 않되 '학교회의 · 학교회장'만 뺀다
add("belief", ["교회"], { left: "(?<!학)" });
add("belief", ["목사", "스님", "수녀", "성경", "선교", "본당", "연등", "법당", "공양", "신천지", "교인", "주님", "기독"], { anchor: "word" });
add("belief", ["예수", "불자", "신도"], { anchor: "word", tail: "particle" });
add("belief", ["무당"], { anchor: "word", tail: "(?!벌)" });
add("belief", ["불교"], { tail: "(?!통|환)" });
add("belief", ["미사"], { anchor: "word", prefix: ["주일", "새벽", "성탄", "부활", "저녁", "평일", "장례"], tail: "particle" });
add("belief", ["성당"], { anchor: "word", tail: "(?![동로역])" });
// 기도 — 새벽기도 끝나고 · 기도해 주세요('-기도 하다' · 경기도 · 기도가 막힐까는 아님)
add("belief", ["기도"], { anchor: "word", prefix: ["새벽", "철야", "중보", "통성", "금요", "수요", "감사", "합심", "아침", "식사", "대표"],
  tail: String.raw`(?!\s?하는\s?마음)(?=\s?(?:회|원|문|모임|제목|하|해|했|드리|드려|드릴|중|부탁|시간|끝나|끝내|마치|마친|후|를\s?(?:드리|드려|하|해|부탁|마치)))` });
// 절 · 사찰 — 절에 다녀요 · 우리 절 신도들 · 사찰에 보낼 떡(절반 · 절대 · 사찰음식은 아님)
add("belief", ["절", "사찰"], { anchor: "word",
  tail: String.raw`(?=\s?(?:에\s?(?:다니|다녀|다닙|가|갈|간|보내|보낼|올리|공양|시주|계신|있는\s?스님)|에서\s?(?:법회|공양|행사|기도|스님)|신도|행사|공양|의\s?(?:스님|행사|신도)))` });

/* ---- 정치 · 노조 ---- */
add("politics", [
  "지지 정당", "정당 가입", "정당원", "정치 성향", "노동조합", "민주노총", "한국노총", "전교조", "정치 모임", "정치인", "탄핵", "후원회", "후보 사무소",
  "민주당", "국민의 힘", "국민의당", "정의당", "진보당", "개혁신당", "조국혁신당", "기본소득당", "자유통일당", "공화당", "새누리", "한나라당", "미래통합당", "자유한국당", "열린우리당", "바른미래당",
  "국회의원", "시의원", "구의원", "도의원", "군의원",
  // 적대 대조 2차 — 줄임말 · 지지 · 후보(후보 날짜 · 후보 메뉴는 아님)
  "국힘", "더민주", "더불어민주", "자한당", "민정당", "노사모", "박사모", "지지자", "지지 모임", "지지 선언", "지지 단체", "지지 후보", "지지층", "지지 연설", "지지 집회",
  "예비후보", "후보 사무실", "후보님", "후보자 사무", "선대위", "선거대책", "당대표",
]);
add("politics", ["녹색당", "노동당"], { tail: "particle" });
// 정당 — 뒤에 행사 · 모임 …이 올 때(정당한 가격은 아님)
add("politics", ["정당"], { anchor: "word", tail: String.raw`(?=\s?(?:행사|모임|사무실|활동|가입|대회|당사|후원|연설|집회))` });
add("politics", ["당원"], { anchor: "word", tail: "particle" });
add("politics", ["유세", "출마"], { anchor: "word" });
add("politics", ["시위"], { anchor: "word", prefix: ["촛불", "1인", "반대", "규탄"], tail: "(?!원)" });
// 노조는 앞에 붙어 온다(공무원노조 · 금속노조) — 피아노조율 · 도미노조각 · 모노조명만 뺀다
add("politics", ["노조"], { left: "(?<!피아|도미|모|카지)", tail: "(?![율각명립])" });
add("politics", ["집회"], { anchor: "word", prefix: ["촛불", "태극기", "반대", "규탄", "퇴진", "탄핵", "노동자", "농민", "시민", "주말", "광화문", "도심", "찬성", "총궐기", "추모", "항의", "대규모"] });
add("politics", ["선거", "대선", "총선", "지방선거", "보궐선거", "재보궐"], { tail: String.raw`(?=\s?(?:사무|캠프|운동|유세|후보|출정식|본부))` });
/** 정치인 이름 — 이름만으로는 아니고 뒤에 지지 · 캠프 · 후원 …이 올 때(조국 통일은 아님) */
const POLITICIANS = ["윤석열", "이재명", "한동훈", "이준석", "홍준표", "오세훈", "김문수", "안철수", "문재인", "박근혜", "이명박", "이낙연", "김동연", "조국", "추미애", "나경원", "정청래", "김건희", "유승민", "원희룡", "박지원"];
add("politics", POLITICIANS, { anchor: "word", tail: String.raw`(?=\s?(?:님\s?)?(?:지지|팬클럽|팬카페|후원|캠프|선대위|사무실|당선|낙선|사퇴|탄핵|대통령|후보|의원|대표|퇴진|구속|석방))` });

/* ---- 범죄 경력 ---- */
add("crime", [
  "전과 기록", "전과자", "범죄 경력", "교도소", "집행유예", "벌금형", "형사 재판", "보호관찰", "음주 운전", "기소됐", "기소되", "기소 유예", "형사 사건", "경찰 조사", "경찰서 조사", "검찰 조사",
  "피의자", "가석방", "마약 투약", "마약 사범", "마약 혐의", "마약 전과", "감옥", "구치소", "전자발찌", "재판 중", "대마초", "필로폰",
  // 적대 대조 2차 — 줄임말 · 흔한 말
  "고소당", "고소를 당", "고발당", "고발을 당", "피소", "피고인", "피고소인", "재판을 받", "재판 받", "재판에 넘겨", "성범죄", "criminal record", "convicted", "felony",
]);
add("crime", ["체포", "수감", "출소", "복역", "실형", "징역", "소년원", "감방", "폭행"], { anchor: "word" });
add("crime", ["전과", "빨간 줄", "집유"], { anchor: "word", tail: "particle" });
add("crime", ["구속"], { anchor: "word", tail: String.raw`(?=\s?(?:됐|되|돼|중|기소|영장|수감|상태|이에요|됨|된))` });
add("crime", ["수사"], { anchor: "word", tail: String.raw`(?=\s?(?:를\s?|을\s?)?(?:받|중|대상|협조))` });
// 빵에 갔다 · 형 살고 나왔다 · 음주 걸려서(빵집에 갔다 · 형이 여기 살고 있어요는 아님)
addPattern("crime", String.raw`(?<![가-힣])빵에\s?(?:갔|다녀|들어갔|있었|살다)`);
addPattern("crime", String.raw`(?<![가-힣])형(?:을)?\s?(?:살고\s?나왔|살다\s?나왔|살고\s?왔|살았|받았|선고)`);
addPattern("crime", String.raw`(?<![가-힣])음주(?:로)?\s?(?:걸려|걸렸|걸린|단속|측정|사고)`);
// '-죄로 · -죄명' — 사기죄로(죄송합니다는 아님)
addPattern("crime", String.raw`[가-힣]{1,4}죄\s?(?:로|명|목)`);

/* ---- 생체 · 유전 ---- */
add("body", ["유전병", "brca", "유전자 검사 결과", "유전 질환", "유전성 질환", "유전자 변이"]);
add("body", ["유전자 검사", "dna 검사", "유전 검사", "홍채", "지문 인식", "지문 등록", "얼굴 인식", "안면 인식"], { tier: "person" });
addPattern("body", String.raw`유전자\s?검사(?:를)?\s?(?:받|했|해)`);

/* ---- 인종 · 민족 ---- */
add("origin", ["조선족", "혼혈", "다문화 가정", "탈북", "새터민", "북한이탈주민", "결혼이민", "결혼 이민"]);
// 동포는 앞에 붙어 온다(재중동포 · 중국 동포) — 뒤는 조사나 끝(동포장은 아님)
add("origin", ["동포"], { tail: "particle" });
add("origin", ["인종", "흑인", "귀화"], { anchor: "word" });
// 다문화는 사람을 가리킬 때만(다문화 아이 · 다문화 가족) — 다문화 축제 · 다문화 거리는 행사 · 장소 말
add("origin", ["다문화"], { anchor: "word", tail: String.raw`(?=\s?(?:가정|가족|아이|자녀|학생|엄마|어머니|아빠|아버지|부부|배경|출신|이에요|이라|인데|라서))` });
add("origin", ["백인"], { anchor: "word", tail: "(?!분)" });
add("origin", ["고려인"], { anchor: "word", tail: "particle" });
addPattern("origin", String.raw`북한(?:에서|서)\s?(?:왔|온|넘어)|북한\s?출신|북한이\s?고향`);

for (const [kind, word] of SPACED_SHORT) push(kind, "strict", String.raw`(?<![가-힣])${[...word].join(" ")}(?=\s(?:중|있|이|했|해|때문|진단|증|약))`);

/** 사람 — 저 · 아이 · 엄마 · 몸 · 허리처럼 사람을 가리키는 말(뒤는 조사나 끝). '나'는 '나는 · 나도 …'만(열이 나요 · 나서의 나는 움직씨 끝) */
const PERSON = new RegExp(String.raw`(?<![가-힣])(?:나(?:는|도|를|랑|한테|에게|의|만)(?![가-힣])|(?:${alt([
  "저", "제", "제가", "내", "내가", "본인", "아이", "애", "아기", "애기", "아들", "딸", "엄마", "아빠", "어머니", "아버지", "어머님", "아버님", "남편", "아내", "와이프", "신랑", "부모님", "시어머니", "장모님",
  "할머니", "할아버지", "동생", "언니", "오빠", "누나", "형", "친구", "가족", "남자친구", "여자친구", "남친", "여친", "몸", "허리", "무릎", "어깨", "발목", "손목", "척추", "골반", "배", "머리", "피부",
  "치아", "이빨", "잇몸", "다리", "팔", "목", "눈", "손가락", "발가락", "얼굴",
])})${PARTICLE_TAIL})`, "u");
/** 사람이 아닌 것 — 반려동물 · 기기 · 집 설비 · 식물 · 가게 일 */
const OBJECT = new RegExp(alt([
  "강아지", "고양이", "반려", "애완", "동물", "댕댕이", "멍멍이", "냥이", "중성화", "햄스터", "앵무새",
  "노트북", "컴퓨터", "휴대폰", "핸드폰", "스마트폰", "태블릿", "아이패드", "아이폰", "갤럭시", "모니터", "키보드", "프린터", "배터리", "액정", "전원",
  "차량", "자동차", "엔진", "타이어", "오토바이", "자전거", "보일러", "냉장고", "에어컨", "세탁기", "건조기", "식기세척기", "정수기", "도어락", "배관", "하수구", "변기", "누수",
  "식물", "화분", "나무", "인테리어", "건물", "매장", "시스템", "사이트", "홈페이지", "개업", "개원", "간판", "화환", "리모델링", "시공", "공사", "견적", "납품", "기계", "장비", "부품",
]), "gu");

/* ---- 물건이 주어인 건강 말 ---- */
/**
 * 2026-12-20 독립 대조 3차: 물건 말이 글 어디에든 있으면 건강 판단을 껐다('매장에서 넘어져서 다쳤어요 · 자동차 사고로 입원 · 휴대폰으로 문의드려요 통증이 심해서요'가 빠짐).
 * 물건 예외는 그 물건이 같은 마디에서 그 건강 말의 주어(또는 바로 꾸미는 말)일 때만 — '노트북이 열이 나요 · 노트북 전원이 안 켜지는 증상 · 컴퓨터 진단 · 중성화 수술'.
 *   마디: 문장 끝(. ? ! 줄바꿈)과 이음말(-서 · -고 · -는데 · -니까 · -지만 · -면서 · -해 · -져 · -돼) 뒤 띄어쓰기에서 끊는다(자동차 사고가 심해 | 입원했어요)
 *   주어: 물건 말이 든 어절이 '이 · 가 · 은 · 는 · 도 · 의'로 끝나거나(에서 · 으로 · 에 · 와 …는 아님), 물건 말만 쓰고 다음 어절이 건강 말이거나 '-이 · -가' 붙은 그 물건의 부분(전원이 · 엔진이)
 */
const CLAUSE_CUT = /[.?!\n]|(?<=[가-힣](?:서|고|는데|은데|인데|니까|지만|면서|해|여|져|돼))\s/gu;
const SUBJECT_END = /(?:이|가|은|는|도|의)$/u;
const NOT_SUBJECT_END = /(?:에서|에게|한테|으로|로|에|와|과|랑|하고|처럼|보다|까지|부터)(?:는|은|도|의)?$/u;
const isSubjectWord = (word: string) => SUBJECT_END.test(word) && !NOT_SUBJECT_END.test(word);
function objectSubject(text: string, index: number): boolean {
  let start = 0, end = text.length;
  for (const cut of text.matchAll(CLAUSE_CUT)) {
    const at = cut.index ?? 0;
    if (at + cut[0].length <= index) start = at + cut[0].length;
    else if (at >= index) { end = at; break; }
  }
  const clause = text.slice(start, end), at = index - start;
  for (const object of clause.matchAll(OBJECT)) {
    const from = object.index ?? 0, to = from + object[0].length;
    if (from >= at) break;
    const spaceAt = clause.indexOf(" ", to);
    const wordEnd = spaceAt < 0 ? clause.length : spaceAt;
    if (wordEnd >= at) return true; // 건강 말과 한 어절(컴퓨터진단)
    const suffix = clause.slice(to, wordEnd);
    if (suffix && isSubjectWord(suffix)) return true; // 노트북이 · 반려견이
    if (suffix) continue; // 매장에서 · 휴대폰으로 · 건물에
    const nextEnd = clause.indexOf(" ", wordEnd + 1);
    const next = clause.slice(wordEnd + 1, nextEnd < 0 ? clause.length : nextEnd);
    if (wordEnd + 1 >= at || (nextEnd < 0 || nextEnd >= at)) return true; // 바로 꾸밈(중성화 수술 · 컴퓨터 진단)
    if (isSubjectWord(next)) return true; // 그 물건의 부분이 주어(노트북 전원이 · 보일러 열이)
  }
  return false;
}

/* ---- 반려동물이 주어인 건강 말 ---- */
/** 반려동물 — 이 말이 건강 말보다 앞(같은 문장)에 있고 그 문장에 사람 말이 없으면 반려동물의 건강이다(사람의 개인정보가 아니다) */
const PET_WORDS = ["강아지", "고양이", "반려견", "반려묘", "반려동물", "애견", "애묘", "애완견", "애완묘", "노견", "노령견", "노묘", "노령묘", "댕댕이", "멍멍이", "냥이", "아깽이", "강쥐", "말티즈", "말티푸", "푸들",
  "포메라니안", "포메", "비숑", "시츄", "시추", "진돗개", "리트리버", "웰시코기", "코기", "닥스훈트", "치와와", "요크셔테리어", "요크셔", "페키니즈", "슈나우저", "시바견", "비글", "보더콜리", "사모예드", "허스키",
  "믹스견", "스피츠", "코숏", "먼치킨", "랙돌", "러시안블루", "페르시안", "햄스터", "앵무새", "고슴도치", "기니피그", "페럿"];
const PET = new RegExp(alt(PET_WORDS), "u");
/** 사람 — 반려동물 글에서도 사람이라고 볼 말(저 · 엄마 · 아이 · 임산부 …). '제 강아지 · 제가 키우는'의 저 · 제는 주인일 뿐 */
const HUMAN = new RegExp(String.raw`(?<![가-힣])(?:${alt([
  "저", "제", "제가", "내", "내가", "나", "본인", "아이", "애", "아기", "애기", "아들", "딸", "엄마", "아빠", "어머니", "아버지", "어머님", "아버님", "남편", "아내", "와이프", "신랑", "부모님", "시어머니", "장모님",
  "할머니", "할아버지", "동생", "언니", "오빠", "누나", "형", "친구", "가족", "남자친구", "여자친구", "남친", "여친", "손님", "어르신", "임산부", "임부", "산모", "수유부", "장애인", "환자", "사람",
])})${PARTICLE_TAIL}(?!(?:가|는|도|의)?\s?(?:${alt(PET_WORDS)}|키우|기르|데리|데려|반려|애완))`, "u");
const PET_KINDS = new Set<SensitiveKind>(["health", "body", "origin"]);
/** 반려동물이 주어이거나(강아지가 관절이 안 좋아요) 그 말이 바로 반려동물을 꾸미면(혼혈 강아지 · 당뇨 강아지 사료) 반려동물의 일이다 */
const PET_AFTER = new RegExp(String.raw`^\s?(?:${alt(PET_WORDS)})`, "u");
function petSubject(text: string, index: number, matchEnd: number): boolean {
  const start = Math.max(text.lastIndexOf(".", index - 1), text.lastIndexOf("?", index - 1), text.lastIndexOf("!", index - 1)) + 1;
  const ends = [".", "?", "!"].map((mark) => text.indexOf(mark, index)).filter((at) => at >= 0);
  const clause = text.slice(start, ends.length ? Math.min(...ends) : text.length);
  return (PET.test(text.slice(start, index)) || PET_AFTER.test(text.slice(matchEnd))) && !HUMAN.test(clause);
}

/* ---- 장소로 쓴 기관 이름 ---- */
/** 기관 이름 + 앞 · 옆 · 건너편 …은 길 안내다(교회 앞 픽업 · 정형외과 옆 건물). '저희 · 우리 · 다니는' 교회는 그대로 둔다 */
const INSTITUTIONS = ["교회", "성당", "절", "사찰", "법당", "성원", "모스크", "병원", "의원", "외과", "내과", "인과", "치과", "한의원", "정신과", "피부과", "비뇨기과", "이비인후과", "안과", "소아과", "약국", "보건소",
  "요양원", "교도소", "구치소", "경찰서", "법원", "검찰청", "당사", "사무소", "기도원", "회관"];
const PLACES = ["앞", "옆", "건너편", "건너", "맞은편", "근처", "부근", "뒤편", "뒷길", "사거리", "삼거리", "오거리", "정류장", "입구", "주차장", "골목"];
const LANDMARK = new RegExp(String.raw`(?<!(?:우리|저희|다니는|섬기는)\s?)(?<![가-힣])[가-힣]*(?:${alt(INSTITUTIONS)})(?=\s?(?:${alt(PLACES)})(?:${PARTICLES})*(?![가-힣]))`, "gu");

export function sensitiveKind(message: string): SensitiveKind | null {
  let text = composeJamo(normalizeText(message)).normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  for (const [re, fixed] of TYPO_RE) text = text.replace(re, fixed);
  text = text.replace(LANDMARK, "장소");
  const person = PERSON.test(text);
  const joined = joinSpacedRuns(text);
  for (const entry of ENTRIES) {
    for (const source of joined === text ? [text] : [text, joined]) {
      for (const match of source.matchAll(entry.re)) {
        // 반려동물이 주어인 건강 말은 그 자리만 건너뛴다(같은 글의 다른 자리는 계속 본다)
        const at = match.index ?? 0;
        if (PET_KINDS.has(entry.kind) && petSubject(source, at, at + match[0].length)) continue;
        if (entry.tier === "strict") return entry.kind;
        if (entry.tier === "unlessObject" && (person || !objectSubject(source, at))) return entry.kind;
        if (entry.tier === "person" && person && !objectSubject(source, at)) return entry.kind;
        break;
      }
    }
  }
  return null;
}
