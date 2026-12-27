import type { CSSProperties } from "react";

/* 선 그림 한 장 — 파일은 틀(mask)이고 색은 글과 같은 색(currentColor)이라 밝은 · 어두운 화면이 같은 파일을 쓴다. 크기는 부르는 화면의 CSS. 규칙 시험: scripts/rule-tabs-new-look.test.ts T7 */
export function LineArt({ src, className }: { src: string; className: string }) {
  const image = `url(${src})`;
  return <i className={className} aria-hidden="true" style={{ WebkitMaskImage: image, maskImage: image } as CSSProperties} data-line-art="" />;
}
