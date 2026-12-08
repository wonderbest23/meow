import Link from "next/link";
import { ACCOUNT_DELETION, ACCOUNT_DELETION_PATH, accountDeletionSections } from "../../lib/platform-legal/account-deletion";
import { getPlatformLegalSettings } from "../../lib/platform-legal/repository";
import { pageMetadata } from "../site-metadata";

/* 계정 삭제 안내 — 로그인 없이 열리는 공개 페이지. 글은 lib/platform-legal/account-deletion.ts 한 곳. */
export const metadata = pageMetadata({ title: ACCOUNT_DELETION.metaTitle, description: ACCOUNT_DELETION.metaDescription, path: ACCOUNT_DELETION_PATH });

export const dynamic = "force-dynamic";

export default async function AccountDeletionPage() {
  const settings = await getPlatformLegalSettings();
  const sections = accountDeletionSections(settings.supportEmail?.trim() || null);
  return (
    <main className="platform-legal-page">
      <header className="platform-legal-header">
        <Link href="/" aria-label={ACCOUNT_DELETION.homeLabel}><img src="/today-startup-logo-2026-sm.webp" width="384" height="96" alt={ACCOUNT_DELETION.logoAlt} /></Link>
      </header>
      <div className="platform-legal-layout">
        <article className="platform-legal-document">
          <header>
            <h1>{ACCOUNT_DELETION.title}</h1>
            <p>{ACCOUNT_DELETION.summary}</p>
          </header>
          {sections.map((section) => (
            <section key={section.title}>
              <h2>{section.title}</h2>
              {section.paragraph && <p>{section.paragraph}</p>}
              {section.items && <ul>{section.items.map((item) => <li key={item}>{item}</li>)}</ul>}
              {section.link && <p>{section.link.href.startsWith("/") ? <Link href={section.link.href}>{section.link.label}</Link> : <a href={section.link.href}>{section.link.label}</a>}</p>}
            </section>
          ))}
        </article>
      </div>
    </main>
  );
}
