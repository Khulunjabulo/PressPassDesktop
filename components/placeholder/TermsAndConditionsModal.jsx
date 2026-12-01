'use client';

import { X, AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legalContent';

export default function TermsAndConditionsModal({ isOpen, onClose, onAccept }) {
  const [hasReadTerms, setHasReadTerms] = useState(false);

  if (!isOpen) return null;

  const handleAccept = () => {
    if (!hasReadTerms) return;
    onAccept();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-60">
      <div className="bg-white rounded-lg w-full max-w-2xl mx-4 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between p-6 border-b sticky top-0 bg-white z-10 rounded-t-lg">
          <h2 className="text-xl font-bold text-gray-900">Advertising Terms and Conditions</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors" aria-label="Close">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          <div className="space-y-6 text-gray-700">
            <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 rounded">
              <div className="flex items-start">
                <AlertTriangle className="w-5 h-5 text-yellow-600 mr-3 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-yellow-700">
                  Your campaign is subject to payment verification, ad review, placement availability, and the full{' '}
                  <a href="/terms#advertising" target="_blank" rel="noreferrer" className="underline font-semibold">
                    Terms of Service
                  </a>.
                </p>
              </div>
            </div>

            <section>
              <h3 className="text-lg font-semibold text-gray-900 mb-3">Ad content and images</h3>
              <ul className="list-disc list-inside space-y-2 text-sm">
                <li>Ads must be lawful, accurate, non-deceptive, and must not infringe another person’s rights.</li>
                <li>Illegal, discriminatory, sexually explicit, malicious, or otherwise prohibited material and destinations are not accepted.</li>
                <li>You must own or have permission to use every submitted image and destination.</li>
                <li>Image files must be JPEG, PNG, GIF, or WebP, no larger than 300 KB each, and meet the displayed placement dimensions.</li>
              </ul>
            </section>

            <section>
              <h3 className="text-lg font-semibold text-gray-900 mb-3">Payment and delivery problems</h3>
              <p className="text-sm">
                Pricing and campaign duration are shown before payment. If a paid campaign fails to display or materially
                under-delivers because of a Press Pass issue, email {LEGAL_CONTACT_EMAIL} with the ad ID, payment
                reference, affected dates, and a description. We will investigate and, where practical, correct the
                issue or extend the campaign. If paid delivery was not provided and cannot reasonably be remedied, we
                will offer a proportionate refund for the undelivered portion, subject to applicable law.
              </p>
            </section>

            <section>
              <h3 className="text-lg font-semibold text-gray-900 mb-3">Your responsibility</h3>
              <p className="text-sm">
                You are responsible for your ad, destination page, rights, and compliance. We may reject or remove ads
                that breach the Terms of Service or applicable law. No particular clicks or conversions are guaranteed.
              </p>
            </section>

            <p className="text-sm">
              Questions or paid-ad delivery reports: <a className="underline" href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>.
            </p>
          </div>
        </div>

        <div className="border-t p-6 bg-gray-50 sticky bottom-0 rounded-b-lg">
          <div className="flex items-start space-x-3 mb-4">
            <input
              type="checkbox"
              id="advertising-terms-checkbox"
              checked={hasReadTerms}
              onChange={(event) => setHasReadTerms(event.target.checked)}
              className="w-5 h-5 mt-0.5 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500 cursor-pointer"
            />
            <label htmlFor="advertising-terms-checkbox" className="text-sm text-gray-700 cursor-pointer select-none">
              I have read and agree to these advertising terms and the Terms of Service.
            </label>
          </div>
          <div className="flex justify-end space-x-3">
            <button onClick={onClose} className="px-6 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-100 transition-colors">
              Cancel
            </button>
            <button
              onClick={handleAccept}
              disabled={!hasReadTerms}
              className={`px-6 py-2 rounded-md font-medium transition-colors ${
                hasReadTerms ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
            >
              Accept & Continue
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
