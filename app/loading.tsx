import FirstLoading from "../components/first-loading";

/* 앱 첫 로딩 — 홈페이지와 같은 우주 속으로 들어가며 로고 둘레를 둥근 게이지가 돈다(components/first-loading.tsx · 시험 first-loading) */
export default function Loading() {
  return <main><FirstLoading note="화면을 준비하고 있어요" /></main>;
}
