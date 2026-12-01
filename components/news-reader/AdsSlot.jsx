'use client';

import { useEffect, useState } from 'react';
import { selectDisplayAd } from '@/lib/displayAdSchedule';
import { isAdultAdUrl, normalizeAdDestinationUrl } from '@/lib/adUrlPolicy';

const AD_TYPE_ALIASES = {
  rectangles: 'sidebar_rectangle',
  skyscrapers: 'sidebar_skyscraper',
};

async function trackAdEvent(adId, action) {
  try {
    const response = await fetch('/api/ads/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adId, action }),
    });

    if (!response.ok) {
      throw new Error(`Ad ${action} tracking failed: ${response.status}`);
    }
  } catch (error) {
    console.error(`Failed to track ad ${action}:`, error);
  }
}

export default function AdSlot({
  label = 'Sponsored advertisement',
  height = 250,
  width = '100%',
  preferredType = null,
  className = '',
}) {
  const adType = AD_TYPE_ALIASES[preferredType] || preferredType || 'all';
  const [ads, setAds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;

    const loadAds = async () => {
      try {
        const response = await fetch(
          `/api/ads?type=${encodeURIComponent(adType)}&status=active`,
          { cache: 'no-store' }
        );
        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data.error || `Ad request failed: ${response.status}`);
        }

        if (active) setAds(Array.isArray(data.ads) ? data.ads : []);
      } catch (error) {
        console.error(`Failed to load ${adType} ads:`, error);
        if (active) setAds([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAds();
    const refreshId = window.setInterval(loadAds, 60_000);

    return () => {
      active = false;
      window.clearInterval(refreshId);
    };
  }, [adType]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  const ad = selectDisplayAd(ads, now);
  const destination = ad ? normalizeAdDestinationUrl(ad.url) : null;
  const imageIsValid = typeof ad?.desktopImage === 'string' &&
    ad.desktopImage.startsWith('data:image/');
  const isEligibleAd = ad && imageIsValid && destination && !isAdultAdUrl(destination);

  useEffect(() => {
    if (isEligibleAd) void trackAdEvent(ad.id, 'impression');
  }, [ad?.id, isEligibleAd]);

  if (loading) {
    return (
      <div
        className={`w-full rounded-2xl border border-blue-100 bg-blue-50/70 animate-pulse ${className}`}
        style={{ height, width }}
        aria-label={`Loading ${label.toLowerCase()}`}
      />
    );
  }

  if (!isEligibleAd) return null;

  return (
    <a
      href={destination.toString()}
      target="_blank"
      rel="noopener noreferrer sponsored"
      onClick={() => void trackAdEvent(ad.id, 'click')}
      className={`group relative block overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#329ae1] focus-visible:ring-offset-2 ${className}`}
      style={{ height, width }}
      aria-label={`${label}: ${ad.title || 'Open sponsored advertisement'}`}
    >
      <img
        src={ad.desktopImage}
        alt={ad.title || 'Sponsored advertisement'}
        className="h-full w-full object-contain"
        loading="lazy"
        decoding="async"
      />
      <span className="absolute left-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
        Sponsored
      </span>
    </a>
  );
}
