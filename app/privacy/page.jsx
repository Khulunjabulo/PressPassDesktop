import Link from 'next/link';
import { LEGAL_LAST_UPDATED, privacySections } from '@/lib/legalContent';

export default function PrivacyPage() {
  return (
    <article className="max-w-4xl mx-auto p-6">
      <h1 className="text-3xl font-bold mb-2">Privacy Policy</h1>
      <p className="mb-6 text-sm text-gray-600">Last updated: {LEGAL_LAST_UPDATED}</p>
      <div className="prose text-gray-800">
        {privacySections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}
        <p><a href="/docs/privacy.pdf" download="press-pass-privacy-policy.pdf">Download this Privacy Policy as PDF</a></p>
        <p><Link href="/terms">Read the Terms of Service</Link></p>
      </div>
    </article>
  );
}
