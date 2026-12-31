/*
 * 오류 화면의 [다시 시도] — 화면을 그리는 파일을 못 받은 오류(배포로 파일이 바뀐 뒤 오래 열어 둔 화면)는 그 자리에서 다시 그려도 같은 파일을 또 찾는다.
 * 그때는 화면을 새로 연다. 다른 오류는 예전처럼 그 자리에서 다시 그린다. 규칙: scripts/rule-page-files.test.ts 4)
 */
export function retryScreen(error: Error, reset: () => void, reload: () => void = () => window.location.reload()) {
  if (error?.name === "ChunkLoadError") reload(); else reset();
}
