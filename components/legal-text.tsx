import { Fragment } from "react";
import { legalTextParts } from "../lib/platform-legal/contact-links";

/** 법적 고지 한 문장 — 전화 · 메일은 누르면 전화 · 메일이 열린다(문장은 그대로, lib/platform-legal/contact-links.ts) */
export function LegalText({ text }: { text: string }) {
  return <>{legalTextParts(text).map((part, index) => part.href
    ? <a key={index} href={part.href} data-legal-contact="">{part.text}</a>
    : <Fragment key={index}>{part.text}</Fragment>)}</>;
}
