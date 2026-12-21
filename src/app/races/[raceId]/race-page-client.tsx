'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import RaceDetailsTabs from '@/components/RaceDetailsTabs';
import { fetchGzipJson, fetchJsonWithApiFallback } from '@/lib/client-results-fetch';
import type { RaceData } from '@/types/datatable';
import { getAssets, type AssetEntry } from '@/lib/assetCollections';

type CalendarEntry = {
  Date: string;
  raceId?: string;
};

interface RacePageClientProps {
  raceId: string;
  hero?: AssetEntry;
  hasReports: boolean;
}

export default function RacePageClient({ raceId, hero, hasReports }: RacePageClientProps) {
  const searchParams = useSearchParams();
  const initialCategoryFilter = searchParams.get('category') ?? '';
  const initialYearFilter = searchParams.get('year') ?? '';
  const initialTab = initialYearFilter || initialCategoryFilter ? 'results' : undefined;
  const [data, setData] = useState<RaceData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);
  const [gallery, setGallery] = useState<AssetEntry[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(true);
  const [calendarDates, setCalendarDates] = useState<{
    latestCurrentYear?: string;
    nextRaceDate?: string;
    forEditor?: string[];
  }>({});

  useEffect(() => {
    let isCancelled = false;

    fetchGzipJson<CalendarEntry[]>('/calendar.json.gz').then((result) => {
      if (isCancelled || result.status !== 'ok') return;
      const today = new Date().toISOString().slice(0, 10);
      const currentYear = today.slice(0, 4);
      const entries = result.data
        .filter((entry) => entry.raceId === raceId)
        .sort((a, b) => b.Date.localeCompare(a.Date));
      setCalendarDates({
        latestCurrentYear: entries.find((entry) => entry.Date.slice(0, 4) === currentYear)?.Date,
        nextRaceDate: entries.filter((entry) => entry.Date >= today).pop()?.Date,
        forEditor: [
          ...entries.filter((entry) => entry.Date >= today).reverse(),
          ...entries.filter((entry) => entry.Date < today),
        ].map((entry) => entry.Date),
      });
    });

    return () => {
      isCancelled = true;
    };
  }, [raceId]);

  // Only the hero is baked into the static build; the gallery is fetched on
  // load so newly uploaded photos appear without a redeploy.
  useEffect(() => {
    let isCancelled = false;

    getAssets(`races/${raceId}`)
      .then((assets) => {
        if (isCancelled) return;
        setGallery(assets.filter((asset) => asset.public_id !== hero?.public_id));
      })
      .catch((error) => console.error('Failed to load race gallery:', error))
      .finally(() => {
        if (!isCancelled) setGalleryLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [raceId, hero?.public_id]);

  useEffect(() => {
    let isCancelled = false;

    async function loadRaceData() {
      setIsLoading(true);
      setErrorMessage(null);
      setIsNotFound(false);

      try {
        const result = await fetchJsonWithApiFallback<RaceData>(
          `/api/races/${encodeURIComponent(raceId)}`,
          `/results/${encodeURIComponent(raceId)}.json.gz`
        );

        if (!isCancelled) {
          if (result.status === 'ok') {
            setData(result.data);
          } else if (result.status === 'not-found') {
            setIsNotFound(true);
            setData(null);
          } else {
            throw result.error;
          }
        }
      } catch (error) {
        console.error('Failed to fetch race data on client:', error);
        if (!isCancelled) {
          setErrorMessage(
            'Failed to load race results. Please try again later.'
          );
          setData(null);
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    loadRaceData();
    return () => {
      isCancelled = true;
    };
  }, [raceId]);

  return (
    <main
      id="main-content"
      className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 px-4 py-12 dark:from-slate-950 dark:to-slate-900 sm:px-6 lg:px-8"
    >
      <div className="max-w-6xl mx-auto">
        <nav
          aria-label="Breadcrumb"
          className="mb-4 text-sm text-slate-500 dark:text-slate-400"
        >
          <ol role="list" className="flex flex-wrap gap-2">
            <li>
              <Link href="/" className="text-blue-600 hover:text-blue-800">
                Home
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href="/races" className="text-blue-600 hover:text-blue-800">
                Races
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li
              className="font-semibold text-slate-900 dark:text-slate-100"
              aria-current="page"
            >
              {isLoading ? 'Loading...' : (data?.info.title ?? raceId)}
            </li>
          </ol>
        </nav>

        {isLoading ? (
          <div className="rounded-lg bg-white p-8 text-center shadow-md dark:bg-slate-900">
            <p className="text-gray-600 dark:text-slate-300">
              Loading race results...
            </p>
          </div>
        ) : isNotFound ? (
          <div className="rounded-lg bg-white p-8 text-center shadow-md dark:bg-slate-900">
            <p className="mb-4 text-gray-600 dark:text-slate-300">
              Race not found.
            </p>
            <Link
              href="/races"
              className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Back to Races
            </Link>
          </div>
        ) : errorMessage ? (
          <div className="rounded-lg bg-white p-8 text-center shadow-md dark:bg-slate-900">
            <p className="mb-2 font-semibold text-red-600">{errorMessage}</p>
            <p className="mb-4 text-gray-600 dark:text-slate-300">
              Try again in a few minutes or choose another race.
            </p>
            <Link
              href="/races"
              className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Back to Races
            </Link>
          </div>
        ) : data ? (
          <>
            <h1 className="mb-4 text-4xl font-bold text-gray-900 dark:text-slate-50">
              {data.info.title}
            </h1>
            <RaceDetailsTabs
              raceId={raceId}
              race={data.info}
              contents={data.contents}
              hasGpx={data.hasGpx}
              hasRaceMap={Boolean(data.hasRaceMap)}
              routeGeojson={data.routeGeojson}
              elevationChartData={data.elevationChartData}
              results={data.results}
              resultsError={null}
              heroImage={hero}
              galleryImages={gallery}
              galleryLoading={galleryLoading}
              hasReports={hasReports}
              initialTab={initialTab}
              initialYearFilter={initialYearFilter}
              initialCategoryFilter={initialCategoryFilter}
              latestCalendarDate={calendarDates.latestCurrentYear}
              nextRaceDate={calendarDates.nextRaceDate}
              calendarDates={calendarDates.forEditor}
            />
          </>
        ) : (
          <div className="rounded-lg bg-white p-8 text-center shadow-md dark:bg-slate-900">
            <p className="text-gray-600 dark:text-slate-300">
              No race data available.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
