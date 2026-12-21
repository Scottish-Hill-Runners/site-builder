import { useMemo, useState, useEffect } from 'react';
import type { AssetEntry } from '@/lib/assetCollections';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { markdownRehypePlugins, remarkInlineHtmlOnly } from '@/lib/markdown-html';

const RouteMap = dynamic(() => import('@/components/RouteMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[480px] items-center justify-center rounded-xl border border-gray-200 bg-gray-100 dark:border-slate-700 dark:bg-slate-800">
      <div className="h-9 w-9 animate-spin rounded-full border-4 border-gray-300 border-t-blue-600 dark:border-slate-600 dark:border-t-blue-400" />
    </div>
  ),
});

const ElevationProfile = dynamic(
  () => import('@/components/ElevationProfile'),
  {
    ssr: false,
  }
);
import RaceResultsDataTable, { DisplayColumn, DisplayFilters } from '@/components/RaceResultsDataTable';
import TeamResultsDataTable from '@/components/TeamResultsDataTable';
import {
  getLatestResultYear,
} from '@/lib/results-correction-link';
import { useUnits } from '@/components/UnitsProvider';
import { formatDistance, formatClimb } from '@/lib/units';
import type {
  ElevationChartData,
  RaceInfo,
  RaceResult,
  ResultsFocusContext,
} from '@/types/datatable';
import type { GeoJSON } from 'geojson';
import Obfuscate from 'react-obfuscate';
import ResultCorrectionDialog from '@/components/ResultCorrectionDialog';
import ResultsSubmitDialog from '@/components/ResultsSubmitDialog';
import { openPhotoSubmissionEmail } from '@/lib/photo-submission';
import RaceInfoEditDialog from '@/components/RaceInfoEditDialog';
import RouteSubmitDialog from '@/components/RouteSubmitDialog';
import { CORRECTIONS_EMAIL, RESULTS_EMAIL, UPDATES_EMAIL } from '@/lib/site-config';
import { cloudinaryUrl } from '@/lib/cloudinary';
import RaceReports from '@/components/RaceReports';
import RaceReportCreateDialog from '@/components/RaceReportCreateDialog';
import { matchVenuePlusCode } from '@/lib/plus-code';

interface RaceDetailsTabsProps {
  raceId: string;
  race: RaceInfo;
  contents: string;
  hasGpx: boolean;
  hasRaceMap: boolean;
  routeGeojson?: GeoJSON;
  elevationChartData?: ElevationChartData;
  results: RaceResult[];
  resultsError: string | null;
  heroImage?: AssetEntry;
  galleryImages: AssetEntry[];
  galleryLoading?: boolean;
  hasReports: boolean;
  initialTab?: TabKey;
  initialYearFilter?: string;
  initialCategoryFilter?: string;
  /** Latest calendar occurrence in the current year, in ISO date format. */
  latestCalendarDate?: string;
  /** Earliest calendar occurrence on or after today, in ISO date format. */
  nextRaceDate?: string;
  /** Calendar occurrences, upcoming first, for the race details editor. */
  calendarDates?: string[];
}

type TabKey = 'results' | 'info' | 'gpx' | 'gallery' | 'reports';

function filenameToAltText(sourcePath: string): string {
  const fileName = sourcePath.split('/').pop() ?? sourcePath;
  const baseName = fileName.replace(/\.[^.]+$/, '');
  return baseName.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const TAB_STORAGE_KEY = 'raceDetails.activeTab';

export default function RaceDetailsTabs({
  raceId,
  race,
  contents,
  hasGpx,
  hasRaceMap,
  routeGeojson,
  elevationChartData,
  results,
  resultsError,
  heroImage,
  galleryImages,
  galleryLoading = false,
  hasReports,
  initialTab,
  initialYearFilter = '',
  initialCategoryFilter = '',
  latestCalendarDate,
  nextRaceDate,
  calendarDates,
}: RaceDetailsTabsProps) {
  const { imperial } = useUnits();
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    if (
      initialTab === 'results' ||
      initialTab === 'info' ||
      initialTab === 'gpx' ||
      initialTab === 'gallery' ||
      (initialTab === 'reports' && hasReports)
    ) {
      return initialTab;
    }

    try {
      const saved = window.localStorage.getItem(TAB_STORAGE_KEY);
      if (
        saved === 'results' ||
        saved === 'info' ||
        saved === 'gpx' ||
        saved === 'gallery' ||
        (saved === 'reports' && hasReports)
      )
        return saved as TabKey;
    } catch {}
    return 'info';
  });
  const [viewMode, setViewMode] = useState<'individual' | 'team'>(() => {
    // Auto-detect: if race has teams/legs, default to team view; otherwise individual
    if (race.hasTeams || race.hasLegs) {
      try {
        const saved = window.localStorage.getItem(
          `raceDetails.resultViewMode`
        );
        if (saved === 'individual' || saved === 'team') return saved;
      } catch {}
      return 'team';
    }
    return 'individual';
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, activeTab);
    } catch {}
  }, [activeTab]);
  
  // Persist view mode preference
  useEffect(() => {
    try {
      window.localStorage.setItem(
        `raceDetails.resultViewMode`,
        viewMode
      );
    } catch {}
  }, [viewMode]);
  const [focusedResultContext, setFocusedResultContext] =
    useState<ResultsFocusContext | null>(null);
  const [correctionDialogOpen, setCorrectionDialogOpen] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [infoEditDialogOpen, setInfoEditDialogOpen] = useState(false);
  const [routeDialogOpen, setRouteDialogOpen] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [activeTags, setActiveTags] = useState<Set<string>>(new Set());
  const hasRouteAssets = hasGpx || hasRaceMap;
  const visibleTab = activeTab === 'reports' && !hasReports ? 'info' : activeTab;
  const allTags = [
    ...new Set(galleryImages.flatMap((img) => img.tags ?? [])),
  ].sort();

  function toggleTag(tag: string) {
    setActiveTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  }
  const pageDefaultYear = useMemo(
    () => getLatestResultYear(results),
    [results]
  );
  const effectiveInitialYearFilter = initialYearFilter || pageDefaultYear || '';
  const displayColumns = new Set<DisplayColumn>(['year', 'position', 'name', 'category', 'time']);
  const displayFilters: DisplayFilters =
    {year: effectiveInitialYearFilter, name: '', category: initialCategoryFilter, variant: ''}
  if (race.hasLegs) {
    displayColumns.add('leg');
    displayFilters.leg = '';
  }
  if (race.hasTeams) {
    displayColumns.add('team');
    displayFilters.team = '';
  }
  if (race.hasClubs) {
    displayColumns.add('club');
    displayFilters.club = '';
  }

  const latestCalendarYear = latestCalendarDate?.slice(0, 4);
  const isLatestCalendarEntryPast = Boolean(
    latestCalendarDate && latestCalendarDate < new Date().toISOString().slice(0, 10)
  );
  const missingResultsForLatestEntry =
    isLatestCalendarEntryPast &&
    Boolean(latestCalendarYear) &&
    !results.some((r) => r.year.substring(0, 4) === latestCalendarYear);
  const latestCalendarDateLabel = latestCalendarDate
    ? new Date(`${latestCalendarDate}T00:00:00`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;
  const nextRaceDateLabel = nextRaceDate
    ? new Date(`${nextRaceDate}T00:00:00`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;
  const correctionRaceId = focusedResultContext?.raceId ?? raceId;
  const correctionYear = focusedResultContext?.year ?? pageDefaultYear;
  const correctionFilteredResults = useMemo(
    () =>
      correctionYear
        ? results.filter(
            (r) => r.raceId === correctionRaceId && r.year === correctionYear
          )
        : [],
    [results, correctionRaceId, correctionYear]
  );
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'info', label: 'Race info' },
    { key: 'results', label: 'Results' },
  ];
  const organiser = race.organiser ? Buffer.from(race.organiser, 'base64').toString('utf-8') : null;
  const emailName = organiser && organiser.match(/^([^<@]*)[@<]/)?.[1]?.trim();

  tabs.push({ key: 'gallery', label: 'Gallery' });

  if (hasReports) {
    tabs.push({ key: 'reports', label: 'Reports' });
  }

  if (hasRouteAssets) {
    tabs.push({ key: 'gpx', label: 'Route' });
  }

  return (
    <section className="mb-6 rounded-lg border border-gray-200 bg-white shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div
        role="tablist"
        aria-label="Race details tabs"
        className="flex flex-wrap gap-2 border-b border-gray-200 p-3 dark:border-slate-800"
      >
        {tabs.map((tab) => {
          const isActive = visibleTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`race-tab-panel-${tab.key}`}
              id={`race-tab-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="p-4 sm:p-6">
        {visibleTab === 'results' && (
          <div
            role="tabpanel"
            id="race-tab-panel-results"
            aria-labelledby="race-tab-results"
          >
            {RESULTS_EMAIL && missingResultsForLatestEntry && (
              <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                <p className="mb-2">
                  Results for the race on {latestCalendarDateLabel} have not
                  been uploaded yet. If you have them, please {' '}
                  <button
                    type="button"
                    onClick={() => setSubmitDialogOpen(true)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    submit results.
                  </button>
                </p>
              </div>
            )}
            {resultsError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-center dark:border-red-900 dark:bg-red-950/40">
                <p className="mb-2 font-semibold text-red-700">
                  {resultsError}
                </p>
                <p className="text-sm text-red-600">
                  Try again in a few minutes or choose another race.
                </p>
              </div>
            ) : results.length > 0 ? (
              <div className="space-y-4">
                {/* View mode toggle - only show if race has team/leg data */}
                {(race.hasTeams || race.hasLegs) && (
                  <div className="flex gap-2 border-b border-gray-200 pb-4 dark:border-slate-700">
                    <button
                      onClick={() => setViewMode('individual')}
                      className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                        viewMode === 'individual'
                          ? 'bg-blue-600 text-white'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      Individual Results
                    </button>
                    <button
                      onClick={() => setViewMode('team')}
                      className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                        viewMode === 'team'
                          ? 'bg-blue-600 text-white'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      Team Results
                    </button>
                  </div>
                )}

                {/* Render appropriate results view */}
                {viewMode === 'individual' ? (
                  <RaceResultsDataTable
                    data={results}
                    eras={race.eras}
                    displayColumns={displayColumns}
                    displayFilters={displayFilters}
                    initialSortColumn="position"
                    initialSortDirection="asc"
                    enableRowFocus
                    onFocusContextChange={setFocusedResultContext}
                  />
                ) : (
                  <TeamResultsDataTable
                    data={results}
                    showYearFilter
                    initialYearFilter={effectiveInitialYearFilter}
                  />
                )}
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                  <p className="font-semibold">
                    Spot an error in these results?
                  </p>
                  {CORRECTIONS_EMAIL && focusedResultContext?.raceId && focusedResultContext?.year ? (
                    <p className="mt-1">
                    <button
                        type="button"
                        onClick={() => setCorrectionDialogOpen(true)}
                        className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                      >
                        Send a correction to the results editor
                      </button>
                      <span className="mt-2 text-xs text-blue-800 dark:text-blue-200">
                        {' '}with your correction for {focusedResultContext.raceId}{' '}
                        ({focusedResultContext.year}).
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1">
                      Select the row with the error so we know which race and year.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-600 dark:text-slate-300">
                No results available for {race.title}.
              </p>
            )}
          </div>
        )}

        {visibleTab === 'info' && (
          <div
            role="tabpanel"
            id="race-tab-panel-info"
            aria-labelledby="race-tab-info"
            className="space-y-6"
          >
            {heroImage && (
              <figure className="overflow-hidden rounded-xl border border-gray-200 bg-gray-100 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                <Image
                  src={cloudinaryUrl(heroImage, 'raceHero')}
                  alt={heroImage.title ?? `${race.title}: ${filenameToAltText(heroImage.public_id)}`}
                  width={1600}
                  height={900}
                  sizes="(min-width: 1024px) 900px, 100vw"
                  unoptimized
                  priority
                  referrerPolicy="no-referrer"
                  className="h-56 w-full object-cover sm:h-72"
                />
              </figure>
            )}

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300 sm:grid-cols-2">
              <p>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Venue:
                </span>{' '}
                {race.venue && matchVenuePlusCode(race.venue) ? (
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(race.venue)}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${race.venue} - directions in Google Maps (opens in a new tab)`}
                    className="text-blue-600 underline underline-offset-2 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-200"
                  >
                    {race.venue}
                  </a>
                ) : (
                  race.venue
                )}
              </p>
              <p>
                <span className="font-semibold text-gray-900 dark:text-slate-100">
                  Distance:
                </span>{' '}
                {formatDistance(race.distance, imperial)}
                {'; '}
                <span className="font-semibold text-gray-900 dark:text-slate-100">
                </span>{' '}
                {formatClimb(race.climb, imperial, true)}
              </p>
              {race.maleRecord && (
                <p>
                  <span className="font-semibold text-gray-900 dark:text-slate-100">
                    Male record:
                  </span>{' '}
                  {race.maleRecord}
                </p>
              )}
              {race.femaleRecord && (
                <p>
                  <span className="font-semibold text-gray-900 dark:text-slate-100">
                    Female record:
                  </span>{' '}
                  {race.femaleRecord}
                </p>
              )}
              {race.nonBinaryRecord && (
                <p>
                  <span className="font-semibold text-gray-900 dark:text-slate-100">
                    Non-binary record:
                  </span>{' '}
                  {race.nonBinaryRecord}
                </p>
              )}
              {race.web && (
                <p>
                  <span className="font-semibold text-gray-900 dark:text-slate-100">
                    Website:
                  </span>{' '}
                  <a
                    href={race.web}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 hover:text-blue-800 hover:underline"
                  >
                    {race.web}
                  </a>
                </p>
              )}
              {race.organiser && (
                <p>
                  <span className="font-semibold text-gray-900 dark:text-slate-100">
                    Organiser:
                  </span>{' '}
                  {emailName ? (
                  <span>
                    {emailName}{' '}
                    <Obfuscate style={{ display: 'inline-block' }} 
                      email={organiser}
                      headers={{ subject: `Inquiry about ${race.title}` }}>
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 20 20"
                          width="1em"
                          height="1em"
                          aria-hidden="true"
                          focusable="false"
                          style={{ verticalAlign: 'middle' }}
                        >
                          <path
                            fill="currentColor"
                            d="M2 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4zm2 0v.217l6 4.5 6-4.5V4H4zm12 2.383l-5.447 4.085a1 1 0 0 1-1.106 0L4 6.383V16h12V6.383z"
                          />
                        </svg>
                    </Obfuscate>
                  </span>
                  ) : (
                    organiser
                  )}
                </p>
              )}
              {nextRaceDate && nextRaceDate >= new Date().toISOString().slice(0, 10) && (
                <p>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Next race date:
                  </span>{' '}
                  {nextRaceDateLabel}
                </p>
              )}
            </div>

            <div>
              {contents.trim() ? (
                <div className="prose prose-slate max-w-none prose-headings:text-gray-900 dark:prose-invert dark:prose-headings:text-slate-100">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkInlineHtmlOnly]}
                    rehypePlugins={markdownRehypePlugins}
                  >
                    {contents}
                  </ReactMarkdown>
                </div>
              ) : (
                <p className="text-sm text-gray-600 dark:text-slate-300">
                  No additional content available for this race.
                </p>
              )}
            </div>

            {UPDATES_EMAIL && RESULTS_EMAIL && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                <p className="mt-1">
                  <button
                    type="button"
                    onClick={() => setInfoEditDialogOpen(true)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Update race info
                  </button>
                  {' / '}
                  <button
                    type="button"
                    onClick={() => setSubmitDialogOpen(true)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Submit results
                  </button>
                  {' / '}
                  <button
                    type="button"
                    onClick={() => openPhotoSubmissionEmail(raceId, race.title)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Share race photos
                  </button>
                  {' / '}
                  <button
                    type="button"
                    onClick={() => setRouteDialogOpen(true)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Submit a route
                  </button>
                  {' / '}
                  <button
                    type="button"
                    onClick={() => setReportDialogOpen(true)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Add a race report
                  </button>
                </p>
              </div>
            )}
          </div>
        )}

        {visibleTab === 'reports' && hasReports && (
          <div
            role="tabpanel"
            id="race-tab-panel-reports"
            aria-labelledby="race-tab-reports"
          >
            <RaceReports key={raceId} raceId={raceId} />
            {UPDATES_EMAIL && (
              <button
                type="button"
                onClick={() => setReportDialogOpen(true)}
                className="mt-4 text-sm font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-200"
              >
                Add a race report
              </button>
            )}
          </div>
        )}

        {visibleTab === 'gallery' && (
          <div
            role="tabpanel"
            id="race-tab-panel-gallery"
            aria-labelledby="race-tab-gallery"
            className="space-y-4"
          >
            {allTags.length > 0 && (
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Filter by tag"
              >
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    aria-pressed={activeTags.has(tag)}
                    className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${
                      activeTags.has(tag)
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}
            {galleryImages.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-slate-300">
                {galleryLoading
                  ? 'Loading photos...'
                  : 'There are no photos for this race yet.'}
              </p>
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {galleryImages.map(image => (
                    <figure
                      key={`${image.public_id}`}
                      className="overflow-hidden rounded-lg border border-gray-200 bg-gray-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <Image
                        src={cloudinaryUrl(image, 'gallery')}
                        alt={image.title ?? image.description ?? image.public_id}
                        width={800}
                        height={600}
                        sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw"
                        unoptimized
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-48 w-full object-cover"
                      />
                      {image.description && (
                        <figcaption className="px-3 py-2 text-xs text-gray-600 dark:text-slate-400">
                          {image.description}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              </div>
            )}
            {UPDATES_EMAIL && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                <p className="mt-1">
                  Have a race photo to share?{' '}
                  <button
                    type="button"
                    onClick={() => openPhotoSubmissionEmail(raceId, race.title)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Submit photos by email
                  </button>
                  .
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'gpx' && hasRouteAssets && (
          <div
            role="tabpanel"
            id="race-tab-panel-gpx"
            aria-labelledby="race-tab-gpx"
            className="space-y-4"
          >
            {hasGpx && (
              <>
                {routeGeojson ? (
                  <RouteMap raceName={race.title} geojson={routeGeojson} />
                ) : (
                  <p className="text-sm text-gray-600 dark:text-slate-300">
                    Route map unavailable for this race.
                  </p>
                )}
                <ElevationProfile
                  raceName={race.title}
                  data={elevationChartData}
                />
              </>
            )}
            {hasRaceMap && (
              <div className="space-y-2">
                <p className="text-sm text-gray-700 dark:text-slate-300">
                  Race map preview:
                </p>
                <Image
                  src={`/results/${encodeURIComponent(raceId)}-map.webp`}
                  alt={`${race.title} race map`}
                  width={1200}
                  height={675}
                  unoptimized
                  className="w-full max-w-3xl rounded-lg border border-gray-200 shadow-sm dark:border-slate-700"
                  loading="lazy"
                />
              </div>
            )}
            {UPDATES_EMAIL && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                <p className="mt-1">
                  Have a GPX file for this race?{' '}
                  <button
                    type="button"
                    onClick={() => setRouteDialogOpen(true)}
                    className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:decoration-blue-700 dark:hover:text-blue-200"
                  >
                    Submit a route
                  </button>
                  .
                </p>
              </div>
            )}
          </div>
        )}
      </div>
      {CORRECTIONS_EMAIL && ( 
        <ResultCorrectionDialog
          open={correctionDialogOpen}
          onClose={() => setCorrectionDialogOpen(false)}
          raceId={correctionRaceId}
          raceTitle={race.title}
          year={correctionYear ?? ''}
          results={correctionFilteredResults}
        />
      )}
      {RESULTS_EMAIL && (
        <ResultsSubmitDialog
          open={submitDialogOpen}
          onClose={() => setSubmitDialogOpen(false)}
          raceId={raceId}
          raceTitle={race.title}
        />
      )}
      {UPDATES_EMAIL && (
        <RaceInfoEditDialog
          open={infoEditDialogOpen}
          onClose={() => setInfoEditDialogOpen(false)}
          raceId={raceId}
          raceTitle={race.title}
          race={race}
          organiser={organiser}
          contents={contents}
          calendarDates={calendarDates}
        />
      )}
      {UPDATES_EMAIL && (
        <RaceReportCreateDialog
          open={reportDialogOpen}
          onClose={() => setReportDialogOpen(false)}
          raceId={raceId}
          raceTitle={race.title}
        />
      )}
      {UPDATES_EMAIL && (
        <RouteSubmitDialog
          open={routeDialogOpen}
          onClose={() => setRouteDialogOpen(false)}
          filePath={`races/${raceId}/route.geojson`}
          itemTitle={race.title}
        />
      )}
    </section>
  );
}
