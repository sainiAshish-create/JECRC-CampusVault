import { memo, useMemo, useState } from 'react';
import { Clock, ExternalLink, Play, ThumbsUp } from 'lucide-react';
import type { RtuVideo, RtuVideoMode, VideoTimestamp } from '../types';
import { extractYouTubeVideoId, isValidYouTubeUrl } from '../utils/validation';

interface Props {
  videos: RtuVideo[];
  upvotedIds: string[];
  onUpvote: (videoId: string) => void;
  compactHeader?: boolean;
}

const MODES: RtuVideoMode[] = ['15-Min Crash', 'Concept', 'PYQ'];

function parseTimestamps(raw: string): VideoTimestamp[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VideoTimestamp =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as VideoTimestamp).time === 'string' &&
        typeof (item as VideoTimestamp).label === 'string' &&
        typeof (item as VideoTimestamp).seconds === 'number'
    );
  } catch {
    return [];
  }
}

export const RtuVideoCard = memo(function RtuVideoCard({
  video,
  isUpvoted,
  onUpvote,
  label,
}: {
  video: RtuVideo;
  isUpvoted: boolean;
  onUpvote: (id: string) => void;
  label: 'Primary Rescue' | 'Backup Link';
}) {
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [showEmbed, setShowEmbed] = useState(false);

  const timestamps = useMemo(() => parseTimestamps(video.timestamps_json), [video.timestamps_json]);
  const videoId = extractYouTubeVideoId(video.youtube_url);
  const safeUrl = isValidYouTubeUrl(video.youtube_url) ? video.youtube_url : '#';
  const jumpUrl =
    videoId && activeSeconds > 0
      ? `https://www.youtube.com/watch?v=${videoId}&t=${activeSeconds}s`
      : safeUrl;

  const [imgFailed, setImgFailed] = useState(false);

  return (
    <article className="bg-white border border-slate-200/80 shadow-sm rounded-2xl overflow-hidden flex flex-col">
      <div className="p-5 flex-1 flex flex-col">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-2">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                label === 'Primary Rescue'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {label}
            </span>
            <span>{video.channel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{video.duration_label}</span>
          </div>
          <span className="font-semibold text-indigo-600 whitespace-nowrap shrink-0">
            {video.mode}
          </span>
        </div>

        <h3 className="text-base font-bold text-slate-900 leading-snug mb-3">
          {video.title}
        </h3>

        {showEmbed && videoId ? (
          <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-950 mb-4 border border-slate-200">
            <iframe
              key={`${video.id}-${activeSeconds}`}
              title={video.title}
              src={`https://www.youtube-nocookie.com/embed/${videoId}?start=${activeSeconds}&rel=0`}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowEmbed(true)}
            className="group relative w-full aspect-video rounded-xl overflow-hidden bg-slate-900 mb-4 flex items-center justify-center text-white"
          >
            {videoId && !imgFailed && (
              <img
                src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
                alt={video.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent" />
            <div className="relative z-10 flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-full bg-indigo-600/95 group-hover:bg-indigo-500 shadow-lg flex items-center justify-center transition-colors">
                <Play className="w-5 h-5 fill-white text-white ml-0.5" />
              </div>
              <span className="text-xs font-semibold text-white drop-shadow">
                Play Lecture {activeSeconds > 0 ? `(from ${activeSeconds}s)` : ''}
              </span>
            </div>
          </button>
        )}

        {/* Clickable Timestamp Jumps */}
        {timestamps.length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-medium text-slate-600 mb-2 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Timestamp Jumps
            </p>
            <div className="space-y-1.5">
              {timestamps.map((ts) => {
                const isActive = activeSeconds === ts.seconds && showEmbed;
                return (
                  <button
                    key={ts.time}
                    type="button"
                    onClick={() => {
                      setActiveSeconds(ts.seconds);
                      setShowEmbed(true);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2.5 transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-blue-800 font-medium'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="font-mono tabular-nums text-blue-700 shrink-0">
                      {ts.time}
                    </span>
                    <span className="truncate">{ts.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer actions */}
        <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onUpvote(video.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              isUpvoted
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ThumbsUp className="w-3.5 h-3.5" />
            <span>RTU Helpful</span>
            <span className="font-mono tabular-nums">{video.helpful_votes}</span>
          </button>

          <a
            href={jumpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            Open YouTube
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
});

export function RtuRescueView({ videos, upvotedIds, onUpvote }: Props) {
  // Step 1: Branch & Sem
  const branchSemCombos = useMemo(() => {
    const map = new Map<string, { key: string; branch: string; sem: number; label: string }>();
    for (const v of videos) {
      const key = `${v.branch}__${v.sem}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          branch: v.branch,
          sem: v.sem,
          label: `${v.branch} · Sem ${v.sem}`,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [videos]);

  const [selectedBranchSem, setSelectedBranchSem] = useState<string>(
    branchSemCombos[0]?.key || 'CSE__5'
  );

  // Step 2: Subject & Unit
  const subjectUnitCombos = useMemo(() => {
    const filtered = videos.filter((v) => `${v.branch}__${v.sem}` === selectedBranchSem);
    const map = new Map<string, { key: string; subject: string; unit: number; label: string }>();
    for (const v of filtered) {
      const key = `${v.subject}__${v.unit}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          subject: v.subject,
          unit: v.unit,
          label: `${v.subject} — Unit ${v.unit}`,
        });
      }
    }
    return Array.from(map.values());
  }, [videos, selectedBranchSem]);

  const [selectedSubjectUnit, setSelectedSubjectUnit] = useState<string>('');
  const activeSubjectUnit =
    subjectUnitCombos.some((c) => c.key === selectedSubjectUnit)
      ? selectedSubjectUnit
      : subjectUnitCombos[0]?.key || '';

  // Step 3: Mode
  const [selectedMode, setSelectedMode] = useState<RtuVideoMode>('15-Min Crash');

  // Matching Primary + Backup pair (falls back cleanly to closest mode in unit if exact mode unavailable)
  const matchedPair = useMemo(() => {
    const unitVideos = videos.filter(
      (v) =>
        `${v.branch}__${v.sem}` === selectedBranchSem &&
        `${v.subject}__${v.unit}` === activeSubjectUnit
    );
    const exactMode = unitVideos.filter((v) => v.mode === selectedMode);
    const pool = exactMode.length > 0 ? exactMode : unitVideos;
    const primary = pool.find((v) => !v.is_backup) ?? pool[0] ?? null;
    const backup = pool.find((v) => v.is_backup && v.id !== primary?.id) ?? pool[1] ?? null;
    return { primary, backup, exactMatched: exactMode.length > 0 };
  }, [videos, selectedBranchSem, activeSubjectUnit, selectedMode]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">
          Last-Night RTU Exam Video Rescue
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Zero-search 3-click selector: pick your branch & semester, subject unit, and study mode for 1 Primary + 1 Backup lecture with timestamp jumps.
        </p>
      </div>

      {/* 3-Click Selector Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        {/* Click 1 */}
        <div>
          <p className="text-xs font-medium text-slate-500 mb-2">
            Step 1 · Select Branch & Semester
          </p>
          <div className="flex flex-wrap gap-2">
            {branchSemCombos.map((combo) => (
              <button
                key={combo.key}
                type="button"
                onClick={() => {
                  setSelectedBranchSem(combo.key);
                  setSelectedSubjectUnit('');
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedBranchSem === combo.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {combo.label}
              </button>
            ))}
          </div>
        </div>

        {/* Click 2 */}
        <div className="pt-4 border-t border-slate-100">
          <p className="text-xs font-medium text-slate-500 mb-2">
            Step 2 · Select Subject & Unit
          </p>
          <div className="flex flex-wrap gap-2">
            {subjectUnitCombos.map((combo) => (
              <button
                key={combo.key}
                type="button"
                onClick={() => setSelectedSubjectUnit(combo.key)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSubjectUnit === combo.key
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {combo.label}
              </button>
            ))}
          </div>
        </div>

        {/* Click 3 */}
        <div className="pt-4 border-t border-slate-100">
          <p className="text-xs font-medium text-slate-500 mb-2">
            Step 3 · Choose Study Mode
          </p>
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSelectedMode(mode)}
                className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedMode === mode
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Results: 1 Primary + 1 Backup */}
      {!matchedPair.exactMatched && matchedPair.primary && (
        <p className="text-xs text-amber-700">
          Showing the highest-upvoted available mode ({matchedPair.primary.mode}) for this unit.
        </p>
      )}

      {matchedPair.primary ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <RtuVideoCard
            video={matchedPair.primary}
            label="Primary Rescue"
            isUpvoted={upvotedIds.includes(matchedPair.primary.id)}
            onUpvote={onUpvote}
          />
          {matchedPair.backup ? (
            <RtuVideoCard
              video={matchedPair.backup}
              label="Backup Link"
              isUpvoted={upvotedIds.includes(matchedPair.backup.id)}
              onUpvote={onUpvote}
            />
          ) : (
            <div className="bg-slate-50 border border-dashed border-slate-200 rounded-xl p-8 flex items-center justify-center text-sm text-slate-500">
              No backup link assigned for this unit yet.
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No curated RTU video found for this selector combination.
        </div>
      )}
    </div>
  );
}
