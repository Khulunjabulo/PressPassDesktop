'use client';

import { Facebook, Linkedin } from 'lucide-react';

const XLogo = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white" xmlns="http://www.w3.org/2000/svg">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.741l7.73-8.835L1.254 2.25H8.08l4.213 5.567zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

export default function PrintMediaFooter() {
  const openCookieSettings = () => {
    window.dispatchEvent(new Event('presspass:open-cookie-settings'));
  };

  return (
    <footer className="w-full bg-[#329ae1] text-white py-4 px-6">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex flex-col items-center md:items-start">
          <h3 className="text-sm font-medium mb-1">About Press Pass</h3>
          <a href="/print-media" className="text-sm text-blue-100 hover:text-white transition-colors">
            Publisher information
          </a>
        </div>

        <div className="flex flex-col items-center text-center">
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-blue-100 mb-1">
            <a href="/terms" className="hover:text-white">Terms of Service</a>
            <span>|</span>
            <a href="/privacy" className="hover:text-white">Privacy Policy</a>
            <span>|</span>
            <button onClick={openCookieSettings} className="hover:text-white">
              Cookie settings
            </button>
          </div>
          <p className="text-xs text-blue-100">Press Pass</p>
        </div>

        <div className="flex items-center gap-3">
          <a href="https://www.linkedin.com" target="_blank" rel="noreferrer" className="w-8 h-8 bg-white/20 rounded-sm flex items-center justify-center hover:bg-white/30 transition-colors" aria-label="LinkedIn">
            <Linkedin className="w-4 h-4" />
          </a>
          <a href="https://www.x.com" target="_blank" rel="noreferrer" className="w-8 h-8 bg-white/20 rounded-sm flex items-center justify-center hover:bg-white/30 transition-colors" aria-label="X">
            <XLogo />
          </a>
          <a href="https://www.facebook.com/profile.php?id=61580291516955" target="_blank" rel="noreferrer" className="w-8 h-8 bg-white/20 rounded-sm flex items-center justify-center hover:bg-white/30 transition-colors" aria-label="Facebook">
            <Facebook className="w-4 h-4" />
          </a>
        </div>
      </div>
    </footer>
  );
}
