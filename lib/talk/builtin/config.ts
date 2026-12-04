/*
 * 내장 도구 설정 — 환경값 이름을 한곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_BUILTIN_TOOLS_ENABLED  "1" 일 때만 AI 가 날씨 · 길찾기 · X 검색 · 당근 매물 · 주차장 도구를 쓸 수 있다(기본 꺼짐). 켜도 운영자에게만 —
 *                               손님에게 여는 것은 업체 약관(자료 이용 조건) 검토 뒤
 * 실제 업체는 아직 붙이지 않았다(가입 · 결제 없음). 붙일 때 쓸 열쇠 이름만 정해 둔다 — 지금은 어디서도 읽지 않는다.
 * 업체가 없으면 도구도 없다(운영에서는 언제나 꺼짐). 가짜 업체는 합성 미리보기(이 Mac)와 시험에서만.
 */
export const TALK_BUILTIN_TOOLS_ENV = "TALK_BUILTIN_TOOLS_ENABLED";

/** 실제 업체를 붙일 때의 열쇠 이름 — null 은 공개 API 가 없어 업체 제휴가 먼저 필요한 것 */
export const BUILTIN_PROVIDER_KEYS = {
  weather: "DATA_GO_KR_SERVICE_KEY", // 공공데이터포털 · 기상청 단기예보 조회서비스
  find_parking: "DATA_GO_KR_SERVICE_KEY", // 공공데이터포털 · 전국주차장정보표준데이터
  directions: "ODSAY_API_KEY", // 대중교통 길찾기
  x_search: "X_BEARER_TOKEN", // X 검색 API
  karrot_search: null, // 공개 API 없음
} as const;
