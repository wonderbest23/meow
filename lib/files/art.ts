/* 모음함 파일 종류 그림 — public/icons/files/<종류>.png (선 그림 한 장씩, 색은 화면에서 입힌다). 규칙 시험: scripts/rule-tabs-new-look.test.ts T7 */
export function fileArtUrl(kind: string): string { return `/icons/files/${kind}.png`; }
