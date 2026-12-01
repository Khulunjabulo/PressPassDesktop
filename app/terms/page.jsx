import Link from 'next/link';
import { LEGAL_CONTACT_EMAIL, LEGAL_LAST_UPDATED, termsSections } from '@/lib/legalContent';

export default function TermsPage() {
  return (
    <article className="max-w-4xl mx-auto p-6">
      <h1 className="text-3xl font-bold mb-2">Terms of Service</h1>
      <p className="mb-6 text-sm text-gray-600">Last updated: {LEGAL_LAST_UPDATED}</p>
      <div className="prose text-gray-800">
        {termsSections.map((section) => (
          <section key={section.heading} id={section.heading === 'Payments, campaign delivery, and ad problems' ? 'advertising' : undefined}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}
        <p>Contact: <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a></p>
        <p><a href="/docs/terms.pdf" download="press-pass-terms.pdf">Download these Terms as PDF</a></p>
        <p><Link href="/privacy">Read the Privacy Policy</Link></p>
      </div>
    </article>
  );
}
