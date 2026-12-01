'use client';

import { useEffect, useState } from 'react';

const COOKIE_NAME = 'pp_cookie_consent';
const NOTICE_MAX_AGE = 60 * 60 * 24 * 365;

function hasSeenNotice() {
  if (typeof document === 'undefined') return false;
  return document.cookie.split('; ').some((cookie) => cookie.startsWith(`${COOKIE_NAME}=`));
}

function saveNotice() {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE_NAME}=seen; path=/; max-age=${NOTICE_MAX_AGE}; SameSite=Lax${secure}`;
}

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (!hasSeenNotice()) setVisible(true);

    const openSettings = () => {
      setShowDetails(true);
      setVisible(true);
    };
    window.addEventListener('presspass:open-cookie-settings', openSettings);
    return () => window.removeEventListener('presspass:open-cookie-settings', openSettings);
  }, []);

  const dismiss = () => {
    saveNotice();
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cookie and browser storage notice"
      className="fixed bottom-0 left-0 right-0 z-50 p-4 sm:p-6"
      style={{ background: 'rgba(0,0,0,0.35)' }}
    >
      <div className="mx-auto max-w-3xl rounded-xl bg-white shadow-2xl border border-gray-200 p-5 sm:p-6">
        <h2 className="font-bold text-gray-900 mb-2">Cookies and browser storage</h2>
        <p className="text-sm text-gray-600 mb-4">
          Press Pass uses a necessary first-party cookie to remember that you saw this notice.
          Sign-in and some features use browser storage. The current app does not load optional
          analytics or marketing pixels. Google sign-in and payment providers may use their own
          storage when you choose those features.
        </p>
        {showDetails && (
          <p className="text-sm text-gray-600 mb-4">
            The notice cookie is named pp_cookie_consent and expires after one year. You can clear
            it or other browser storage in your browser settings. Read the{' '}
            <a className="text-blue-700 underline" href="/privacy">Privacy Policy</a> for details.
          </p>
        )}
        <div className="flex flex-wrap gap-2 justify-end">
          {!showDetails && (
            <button
              onClick={() => setShowDetails(true)}
              className="px-4 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-100"
            >
              Cookie details
            </button>
          )}
          <button
            onClick={dismiss}
            className="px-4 py-2 text-sm rounded-lg text-white hover:opacity-90"
            style={{ background: '#329ae1' }}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
