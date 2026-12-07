import FirstLoading from "../components/first-loading";

/* 앱 첫 로딩 — 홈페이지와 같은 우주 바탕 위 로고 + 가는 진행 줄(components/first-loading.tsx · 시험 first-loading) */
export default function Loading() {
  return <main><FirstLoading note="화면을 준비하고 있어요" /></main>;
}
