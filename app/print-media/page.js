'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  BarChart2,
  DollarSign,
  Globe,
  Inbox,
  Link as LinkIcon,
  Monitor,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import PrintMediaHeader from '@/components/Print-mediaUI/header';

function StarRating({ rating }) {
  return (
    <div className="flex space-x-1 text-lg text-yellow-500" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, index) => (
        <span key={index}>{index < rating ? '★' : '☆'}</span>
      ))}
    </div>
  );
}

export default function PrintMediaHome() {
  const [publishers, setPublishers] = useState([]);
  const [publisherStartIndex, setPublisherStartIndex] = useState(0);
  const [publishersLoading, setPublishersLoading] = useState(true);
  const [publishersError, setPublishersError] = useState('');
  const [testimonials, setTestimonials] = useState([]);
  const [testimonialsLoading, setTestimonialsLoading] = useState(true);
  const [testimonialsError, setTestimonialsError] = useState('');

  useEffect(() => {
    const controller = new AbortController();

    async function loadPublications() {
      try {
        const response = await fetch('/api/news-sources', { signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.error || 'Unable to load publications.');
        }
        setPublishers(data.newsources || []);
      } catch (error) {
        if (error.name !== 'AbortError') {
          console.error('Unable to load publications:', error);
          setPublishersError(error.message || 'Unable to load publications.');
        }
      } finally {
        if (!controller.signal.aborted) setPublishersLoading(false);
      }
    }

    async function loadTestimonials() {
      try {
        const response = await fetch('/api/reviews?type=publisher-testimonial', {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.error || 'Unable to load publisher testimonials.');
        }
        setTestimonials(data.reviews || []);
      } catch (error) {
        if (error.name !== 'AbortError') {
          console.error('Unable to load publisher testimonials:', error);
          setTestimonialsError(error.message || 'Unable to load publisher testimonials.');
        }
      } finally {
        if (!controller.signal.aborted) setTestimonialsLoading(false);
      }
    }

    loadPublications();
    loadTestimonials();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (publishers.length <= 5) {
      setPublisherStartIndex(0);
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      setPublisherStartIndex((currentIndex) => (currentIndex + 1) % publishers.length);
    }, 10000);

    return () => window.clearInterval(intervalId);
  }, [publishers.length]);

  const visiblePublishers = publishers.length <= 5
    ? publishers
    : Array.from({ length: 5 }, (_, index) =>
        publishers[(publisherStartIndex + index) % publishers.length]
      );

  return (
    <div className="overflow-hidden bg-gray-50">
      <PrintMediaHeader />

      <main className="pt-16 md:pt-0">
        <section className="mx-auto flex max-w-6xl flex-col items-center justify-between px-6 py-8 md:min-h-[80vh] md:flex-row md:py-10">
          <div className="flex flex-col justify-center md:w-1/2">
            <h1 className="mb-4 text-4xl font-bold text-black sm:text-5xl lg:text-6xl">
              Grow Your Reach. <br />
              Keep Your Voice. <br />
              Get Paid Fairly.
            </h1>
            <p className="mb-6 max-w-lg text-gray-600">
              Press Pass helps South African online community publications reach their audience,
              earn recurring income, and stay independent without extra work.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/signup?role=publisher"
                className="rounded-full bg-[#329ae1] px-8 py-3 text-white transition hover:bg-[#6aa9d3]"
              >
                Join as a Publisher
              </Link>
              <Link
                href="/signin?role=publisher"
                className="font-semibold text-[#287dbf] underline underline-offset-4"
              >
                Publication Sign In
              </Link>
            </div>
          </div>
          <div className="mt-6 flex items-center justify-center md:mt-0 md:w-1/2">
            <Image
              src="/hero section.png"
              alt="Press Pass publisher dashboard"
              className="max-h-[520px] w-full max-w-lg rounded-lg object-contain"
              priority
              width={300}
              height={600}
            />
          </div>
        </section>

        <section className="relative w-full bg-gray-50 py-8 sm:py-10">
          <h2 className="mb-8 text-center text-3xl font-bold text-black sm:text-4xl">
            Why Use Press Pass?
          </h2>
          <div className="mx-auto grid max-w-7xl gap-6 px-6 sm:grid-cols-2">
            {[
              { icon: <Globe size={40} />, title: 'Reach a wider Audience', text: 'Your stories get access to our publishing platform and mobile app.' },
              { icon: <Wallet size={40} />, title: 'Monetize Your Work', text: 'Earn revenue through subscriptions and incentives.' },
              { icon: <ShieldCheck size={40} />, title: 'Stay Independent', text: 'Keep full editorial control and build your brand.' },
              { icon: <Settings size={40} />, title: 'Simplified Tech', text: 'We handle the infrastructure so you can focus on content.' },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border-l-4 bg-white p-6 shadow transition hover:shadow-md"
                style={{ borderLeftColor: '#FFD700' }}
              >
                <div className="mb-4 flex justify-center text-pressblue">{item.icon}</div>
                <h3 className="mb-2 text-lg font-semibold">{item.title}</h3>
                <p className="text-sm text-gray-700">{item.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-8 sm:py-10">
          <h2 className="mb-8 text-center text-3xl font-bold text-black sm:text-4xl">How it works</h2>

          <div className="mb-8 grid gap-6 md:grid-cols-3">
            {[
              { icon: <Inbox size={32} />, title: 'Apply or Get Invited', text: "We'll onboard you according to your needs." },
              { icon: <LinkIcon size={32} />, title: 'Connect Your Feed or Post', text: 'Post stories and grow traffic.' },
              { icon: <DollarSign size={32} />, title: 'Start Earning & Growing', text: 'Get paid monthly with full analytics.' },
            ].map((step) => (
              <div
                key={step.title}
                className="rounded-2xl border-l-4 border-yellow-500 bg-white p-6 shadow-md transition-shadow duration-300 hover:shadow-lg"
              >
                <div className="mb-4 flex justify-center text-pressblue">{step.icon}</div>
                <h3 className="mb-2 text-center text-lg font-bold">{step.title}</h3>
                <p className="text-center text-gray-600">{step.text}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-lg shadow-md">
            <table className="min-w-full overflow-hidden border bg-white text-center">
              <thead className="bg-gray-200 font-bold">
                <tr>
                  <th scope="col" className="p-3">Publication</th>
                  <th scope="col" className="p-3">Viewers</th>
                  <th scope="col" className="p-3">Earnings</th>
                </tr>
              </thead>
              <tbody>
                {publishersLoading ? (
                  <tr><td className="p-5 text-gray-600" colSpan={3}>Loading publications...</td></tr>
                ) : publishersError ? (
                  <tr><td role="alert" className="p-5 text-red-700" colSpan={3}>{publishersError}</td></tr>
                ) : publishers.length ? visiblePublishers.map((publisher) => (
                  <tr key={publisher.id} className="border-t">
                    <td className="p-3 font-semibold">{publisher.name}</td>
                    <td className="p-3">
                      {Number.isFinite(publisher.viewerCount)
                        ? publisher.viewerCount.toLocaleString()
                        : '—'}
                    </td>
                    <td className="p-3">Private</td>
                  </tr>
                )) : (
                  <tr><td className="p-5 text-gray-600" colSpan={3}>No publications listed yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-gray-50 px-6 py-8 sm:py-10">
          <h2 className="mb-8 text-center text-3xl font-bold text-black sm:text-4xl">
            Tools and Support you Get
          </h2>
          <div className="flex flex-wrap justify-center gap-10 text-center">
            <div>
              <Monitor size={32} className="mx-auto mb-1 text-pressblue" />
              <p>Publish Dashboard</p>
            </div>
            <div>
              <BarChart2 size={32} className="mx-auto mb-1 text-pressblue" />
              <p>Analytics &amp; Engagement Reports</p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-6 py-8 sm:py-10" aria-labelledby="publisher-testimonials">
          <h2 id="publisher-testimonials" className="mb-8 text-center text-3xl font-bold text-black sm:text-4xl">
            Publisher Reviews
          </h2>
          {testimonialsLoading ? (
            <p className="text-center text-gray-600">Loading publisher reviews...</p>
          ) : testimonialsError ? (
            <p role="alert" className="text-center text-red-700">{testimonialsError}</p>
          ) : testimonials.length ? (
            <div className="grid gap-6 sm:grid-cols-2">
              {testimonials.map((testimonial) => (
                <article
                  key={testimonial.id}
                  className="rounded-xl border-l-4 bg-white p-6 shadow transition hover:shadow-md"
                  style={{ borderLeftColor: '#FFD700' }}
                >
                  <div className="mb-2 flex h-10 items-center text-3xl">
                    {testimonial.publisherLogo ? (
                      <img
                        src={testimonial.publisherLogo}
                        alt=""
                        className="h-10 max-w-24 object-contain"
                      />
                    ) : '🗞️'}
                  </div>
                  <h3 className="text-lg font-semibold">{testimonial.publisherName}</h3>
                  <StarRating rating={testimonial.rating} />
                  <p className="mt-3 text-sm italic text-gray-700">{testimonial.reviewText}</p>
                </article>
              ))}
            </div>
          ) : (
            <p className="text-center text-gray-600">No publisher reviews yet.</p>
          )}
        </section>

        <section className="w-full bg-[#329ae1] px-6 py-10 text-center">
          <h2 className="mb-4 text-3xl font-bold text-white sm:text-4xl">Ready to grow your reach?</h2>
          <p className="mb-6 text-white/90">Join Press Pass as a publisher.</p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link href="/signup?role=publisher" className="rounded-full bg-white px-6 py-3 font-semibold text-[#287dbf]">
              Join as a Publisher
            </Link>
            <Link href="/signin?role=publisher" className="rounded-full border border-white px-6 py-3 font-semibold text-white">
              Publication Sign In
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
