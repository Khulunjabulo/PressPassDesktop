'use client'

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '@/Firebase/firebase';

function PrintMediaLayout({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublicLanding = pathname === '/print-media' || pathname === '/print-media/';
  const [access, setAccess] = useState({ pathname: null, allowed: false, error: '' });

  useEffect(() => {
    if (isPublicLanding) {
      setAccess({ pathname, allowed: true, error: '' });
      return undefined;
    }

    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        if (active) setAccess({ pathname, allowed: false, error: '' });
        router.replace('/signin?role=publisher');
        return;
      }

      if (active) setAccess({ pathname, allowed: false, error: '' });
      try {
        const response = await fetch('/api/publisher-profile', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });

        if (response.status === 401 || response.status === 403 || response.status === 404) {
          if (active) setAccess({ pathname, allowed: false, error: '' });
          router.replace('/signin?role=publisher');
          return;
        }
        if (!response.ok) {
          throw new Error('Unable to verify publication access. Please try again.');
        }

        if (active) setAccess({ pathname, allowed: true, error: '' });
      } catch (error) {
        console.error('Publication access check failed:', error);
        if (active) setAccess({ pathname, allowed: false, error: error.message });
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [isPublicLanding, pathname, router]);

  if (isPublicLanding) return children;
  if (access.pathname !== pathname || !access.allowed) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 text-center">
        {access.error ? (
          <p role="alert" className="text-red-700">{access.error}</p>
        ) : (
          <p className="text-gray-600">Checking publication access...</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex">
      <main className="flex-grow w-full">{children}</main>
    </div>
  )
}

export default PrintMediaLayout;
