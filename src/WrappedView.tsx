import { useEffect, useMemo, useState } from "react";
import {
    computeWrappedStats,
    friendlyType,
    getAvailableYears,
    getNormalizedScore,
    reexperienceVerb,
    type MediaEntry,
    type MediaType,
} from "./types";
import { StatCard, TasteGalaxy } from "./Stats";

export interface WrappedViewProps {
    entries: MediaEntry[];
    initialYear?: number;
    initialSlide?: number;
    displayName?: string;
    onSlideChange?: (slide: number) => void;
    onBack: () => void;
}

type ViewMode = "slides" | "sheet";

const SHORT_MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const SLIDE_META = [
    { id: "cover", label: "Cover & Pace" },
    { id: "taste", label: "Ratings" },
    { id: "podium", label: "The Podium" },
    { id: "highlights", label: "Plot Twists" },
    { id: "wall", label: "Poster Wall" },
] as const;

function mediaAccent(type: string): string {
    switch (type) {
        case "movie":
            return "var(--accent-movie)";
        case "book":
            return "var(--accent-book)";
        case "tvshow":
            return "var(--accent-tvshow)";
        case "videogame":
            return "var(--accent-videogame)";
        case "boardgame":
            return "var(--accent-boardgame)";
        default:
            return "var(--color-primary)";
    }
}

function mediaSingular(type: MediaType): string {
    switch (type) {
        case "movie":
            return "Movie";
        case "book":
            return "Book";
        case "tvshow":
            return "TV Show";
        case "videogame":
            return "Video Game";
        case "boardgame":
            return "Board Game";
    }
}

function mediaEmoji(type: MediaType): string {
    switch (type) {
        case "movie":
            return "🎬";
        case "book":
            return "📖";
        case "tvshow":
            return "📺";
        case "videogame":
            return "🎮";
        case "boardgame":
            return "🎲";
    }
}

function formatEntryScore(entry: MediaEntry, fallbackScore: number | null): string | null {
    const sys =
        entry.ratingSystem ??
        (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

    if (sys === "head_heart" && entry.headRating != null && entry.heartRating != null) {
        const avg = (entry.headRating + entry.heartRating) / 2;
        return `${avg.toFixed(1)} · H${entry.headRating}/♥${entry.heartRating}`;
    }
    if (sys === "stars_5" && entry.rating != null) {
        return `${entry.rating.toFixed(entry.rating % 1 === 0 ? 0 : 1)}★`;
    }
    if ((sys as string) === "score_10" && entry.rating != null) {
        const stars = Math.max(0.5, Math.min(5, Math.round(entry.rating) / 2));
        return `${stars.toFixed(stars % 1 === 0 ? 0 : 1)}★`;
    }
    if (sys === "thumbs" && entry.rating != null) {
        return entry.rating === 1 ? "👍 Liked" : "👎 Disliked";
    }
    if (fallbackScore !== null) {
        return `${fallbackScore.toFixed(1)} / 5`;
    }
    return null;
}

function formatCompactScore(entry: MediaEntry): string | null {
    const score = getNormalizedScore(entry);
    const sys =
        entry.ratingSystem ??
        (entry.headRating != null && entry.heartRating != null ? "head_heart" : undefined);

    if (score === null) return null;
    if (sys === "thumbs" && entry.rating != null) {
        return entry.rating === 1 ? "👍" : "👎";
    }
    if ((sys as string) === "score_10" && entry.rating != null) {
        const stars = Math.max(0.5, Math.min(5, Math.round(entry.rating) / 2));
        return `${stars.toFixed(stars % 1 === 0 ? 0 : 1)}★`;
    }
    if (sys === "stars_5" && entry.rating != null) {
        return `${entry.rating.toFixed(entry.rating % 1 === 0 ? 0 : 1)}★`;
    }
    return score.toFixed(1);
}

function formatDeltaBadge(delta: number | null): { text: string; tone: "up" | "down" | "flat" } | null {
    if (delta === null) return null;
    if (Math.abs(delta) < 0.05) {
        return { text: "Same as all-time", tone: "flat" };
    }
    const sign = delta > 0 ? "+" : "";
    return {
        text: `${sign}${delta.toFixed(1)} vs all-time`,
        tone: delta > 0 ? "up" : "down",
    };
}

function formatDuration(ms: number): string {
    const hours = ms / 3_600_000;
    if (hours < 24) {
        const roundedHours = Math.max(1, Math.round(hours));
        return hours < 1 ? "same day" : `${roundedHours}h`;
    }
    const days = ms / 86_400_000;
    if (days < 14) {
        const d = Math.round(days);
        return `${d} ${d === 1 ? "day" : "days"}`;
    }
    if (days < 60) {
        const w = (days / 7).toFixed(1).replace(/\.0$/, "");
        return `${w} wks`;
    }
    if (days < 365) {
        const m = (days / 30).toFixed(1).replace(/\.0$/, "");
        return `${m} mos`;
    }
    const y = (days / 365).toFixed(1).replace(/\.0$/, "");
    return `${y} yrs`;
}

export default function WrappedView({
    entries,
    initialYear,
    initialSlide = 0,
    displayName,
    onSlideChange,
    onBack,
}: WrappedViewProps) {
    const availableYears = useMemo(() => getAvailableYears(entries), [entries]);

    const [selectedYear, setSelectedYear] = useState<number>(() => {
        if (initialYear && availableYears.includes(initialYear)) return initialYear;
        return availableYears[0] ?? new Date().getFullYear();
    });

    const activeYear = availableYears.includes(selectedYear)
        ? selectedYear
        : (availableYears[0] ?? new Date().getFullYear());

    const [viewMode, setViewMode] = useState<ViewMode>("slides");
    const [slideIndex, setSlideIndex] = useState(() =>
        Math.max(0, Math.min(SLIDE_META.length - 1, initialSlide))
    );
    useEffect(() => {
        onSlideChange?.(slideIndex);
    }, [slideIndex, onSlideChange]);

    const wrapped = useMemo(
        () => computeWrappedStats(entries, activeYear),
        [entries, activeYear]
    );

    const nonHHDistributions = useMemo(() => {
        const starBuckets = Array.from({ length: 10 }, (_, idx) => ({
            label: `${((idx + 1) * 0.5).toFixed(idx % 2 === 0 ? 1 : 0)}★`,
            count: 0,
        }));
        const normalizedBuckets = Array.from({ length: 6 }, (_, idx) => ({
            label: `${idx} / 5`,
            count: 0,
        }));
        let starTotal = 0;
        let thumbsUp = 0;
        let thumbsDown = 0;
        let normalizedTotal = 0;

        for (const e of wrapped.entries) {
            if (e.ratingSystem === "stars_5" && e.rating != null && e.rating > 0) {
                const slot = Math.min(9, Math.max(0, Math.round(e.rating * 2) - 1));
                starBuckets[slot].count++;
                starTotal++;
            } else if ((e.ratingSystem as string) === "score_10" && e.rating != null && e.rating >= 1) {
                const slot = Math.min(9, Math.max(0, Math.round(e.rating) - 1));
                starBuckets[slot].count++;
                starTotal++;
            } else if (e.ratingSystem === "thumbs" && e.rating != null) {
                if (e.rating === 1) thumbsUp++;
                else thumbsDown++;
            } else {
                const norm = getNormalizedScore(e);
                if (norm !== null) {
                    const slot = Math.min(5, Math.max(0, Math.round(norm)));
                    normalizedBuckets[slot].count++;
                    normalizedTotal++;
                }
            }
        }

        return {
            starBuckets,
            starTotal,
            thumbsUp,
            thumbsDown,
            normalizedBuckets,
            normalizedTotal,
        };
    }, [wrapped.entries]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (document.querySelector(".modal-overlay")) return;
            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }
            if (e.key === "Escape") {
                e.preventDefault();
                onBack();
                return;
            }
            if (viewMode !== "slides" || availableYears.length === 0) return;
            if (e.key === "ArrowRight") {
                e.preventDefault();
                setSlideIndex((prev) => Math.min(SLIDE_META.length - 1, prev + 1));
            } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                setSlideIndex((prev) => Math.max(0, prev - 1));
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [viewMode, availableYears.length, onBack]);

    const handleSelectYear = (yr: number) => {
        setSelectedYear(yr);
        setSlideIndex(0);
    };

    if (availableYears.length === 0) {
        return (
            <div className="flex flex-col gap-5 pb-12">
                <section className="page-sheet">
                    <div className="flex items-center justify-between gap-3">
                        <h1 className="text-4xl">Year in Review</h1>
                        <button type="button" onClick={onBack} className="btn btn-ghost btn-sm">
                            ← Back
                        </button>
                    </div>
                    <div className="empty-state">
                        <p className="empty-line">Nothing to wrap just yet.</p>
                        <p className="empty-sub">
                            Log at least one finished movie, book, show, or game and your pocket-journal Year in Review will appear right here.
                        </p>
                        <button type="button" onClick={onBack} className="btn btn-primary btn-sm">
                            Return to Journal
                        </button>
                    </div>
                </section>
            </div>
        );
    }

    const maxMonthCount = Math.max(...wrapped.monthCounts, 1);
    const sortedTypes = [...wrapped.stats.perType].sort((a, b) => b.count - a.count);
    const totalTypedCount = Math.max(
        sortedTypes.reduce((sum, item) => sum + item.count, 0),
        1
    );
    const otherYears = availableYears.filter((y) => y !== activeYear);

    const headDelta = formatDeltaBadge(wrapped.headDeltaVsAllTime);
    const heartDelta = formatDeltaBadge(wrapped.heartDeltaVsAllTime);

    const hasPlotTwists = Boolean(
        wrapped.biggestHeadOverHeart ||
            wrapped.biggestHeartOverHead ||
            wrapped.biggestGlowUp ||
            wrapped.stats.journey.fastestFinish ||
            wrapped.stats.journey.longestWishlist ||
            wrapped.topCreators.length > 0 ||
            wrapped.topTags.length > 0
    );

    const renderSlide1 = () => (
        <article
            className="page-sheet relative overflow-hidden"
            style={{
                borderTop: "3px solid var(--color-primary)",
            }}
        >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span
                    className="text-xs uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                    style={{
                        background: "color-mix(in srgb, var(--color-primary) 16%, var(--paper-raised))",
                        color: "var(--color-primary)",
                        border: "1px solid var(--app-border)",
                    }}
                >
                    01 · Cover &amp; Pace
                </span>
                {displayName && (
                    <span className="margin-note text-sm">{displayName}&apos;s Journal</span>
                )}
            </div>

            <div className="py-2">
                <h1
                    className="text-4xl sm:text-5xl m-0"
                    style={{ fontFamily: "var(--font-hand)", color: "var(--app-text)" }}
                >
                    Your {activeYear} Wrapped
                </h1>
                <p className="margin-note mt-2 text-lg">
                    {wrapped.totalLogEvents}{" "}
                    {wrapped.totalLogEvents === 1 ? "story" : "stories"} logged across{" "}
                    {wrapped.activeDays} active {wrapped.activeDays === 1 ? "day" : "days"}
                    {wrapped.busiestMonth ? `, peaking in ${wrapped.busiestMonth.name}.` : "."}
                </p>
            </div>

            <div className="stats-grid mt-4">
                <StatCard
                    label="Total logged"
                    value={wrapped.totalLogEvents.toString()}
                    detail={
                        wrapped.uniqueCount === wrapped.totalLogEvents
                            ? wrapped.uniqueCount === 1
                                ? "title finished"
                                : "titles finished"
                            : `${wrapped.uniqueCount} unique titles`
                    }
                />
                {wrapped.reexperienceCount > 0 && (
                    <StatCard
                        label="Rewatches & rereads"
                        value={wrapped.reexperienceCount.toString()}
                        detail="return visits"
                    />
                )}
                <StatCard
                    label="Active days"
                    value={wrapped.activeDays.toString()}
                    detail={`in ${activeYear}`}
                />
                {wrapped.busiestMonth && (
                    <StatCard
                        label="Busiest month"
                        value={wrapped.busiestMonth.name.slice(0, 3)}
                        detail={`${wrapped.busiestMonth.count} logged`}
                    />
                )}
                <StatCard
                    label="Longest streak"
                    value={wrapped.longestWeekStreak.toString()}
                    detail={wrapped.longestWeekStreak === 1 ? "week" : "weeks"}
                />
            </div>

            {/* 12-month mini bar chart */}
            <div className="mt-6">
                <div className="flex items-baseline justify-between gap-2 mb-2.5">
                    <h2 className="stats-section-title !mb-0">Month by Month</h2>
                    <span className="text-xs" style={{ color: "var(--app-muted)" }}>
                        Jan – Dec {activeYear}
                    </span>
                </div>
                <div
                    className="rounded-xl p-3.5 sm:p-4"
                    style={{
                        background: "var(--desk)",
                        border: "1px solid var(--app-border)",
                    }}
                >
                    <div className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end h-32">
                        {wrapped.monthCounts.map((count, idx) => {
                            const isPeak =
                                wrapped.busiestMonth !== null &&
                                count === wrapped.busiestMonth.count &&
                                count > 0;
                            const heightPct =
                                count === 0 ? 4 : Math.max(14, Math.round((count / maxMonthCount) * 100));
                            return (
                                <div
                                    key={SHORT_MONTHS[idx]}
                                    className="flex flex-col items-center justify-end h-full gap-1"
                                    title={`${SHORT_MONTHS[idx]} ${activeYear}: ${count} logged`}
                                >
                                    <span
                                        className="text-[10px] leading-none"
                                        style={{
                                            color: isPeak ? "var(--color-primary)" : "var(--app-muted)",
                                            opacity: count > 0 ? 1 : 0,
                                        }}
                                    >
                                        {count}
                                    </span>
                                    <div className="w-full flex-1 flex items-end">
                                        <div
                                            className="w-full rounded-t-sm transition-all duration-300"
                                            style={{
                                                height: `${heightPct}%`,
                                                background:
                                                    count === 0
                                                        ? "var(--tape)"
                                                        : isPeak
                                                        ? "var(--color-primary)"
                                                        : "color-mix(in srgb, var(--color-secondary) 75%, var(--paper-raised))",
                                            }}
                                        />
                                    </div>
                                    <span
                                        className="text-[10px] sm:text-xs leading-none"
                                        style={{
                                            color: isPeak ? "var(--app-text)" : "var(--app-muted)",
                                            fontWeight: isPeak ? 600 : 400,
                                        }}
                                    >
                                        {SHORT_MONTHS[idx]}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* Media-type split bars */}
            {sortedTypes.length > 0 && (
                <div className="mt-6">
                    <h2 className="stats-section-title">What You Reached For</h2>
                    <div className="flex flex-col gap-2.5 mt-2">
                        {sortedTypes.map((item) => {
                            const share = Math.round((item.count / totalTypedCount) * 100);
                            return (
                                <div key={item.type} className="flex flex-col gap-1">
                                    <div className="flex items-baseline justify-between gap-2 text-sm">
                                        <span className="capitalize font-medium">
                                            {friendlyType(item.type)}
                                        </span>
                                        <span style={{ color: "var(--app-muted)" }}>
                                            <strong style={{ color: "var(--app-text)" }}>{item.count}</strong>{" "}
                                            ({share}%)
                                        </span>
                                    </div>
                                    <div className="chart-bar-track !h-2">
                                        <div
                                            className="chart-bar-fill"
                                            style={{
                                                width: `${share}%`,
                                                background: mediaAccent(item.type),
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </article>
    );

    const renderSlide2 = () => {
        const hasHH = wrapped.stats.hhEntries.length > 0;
        const maxStar = Math.max(...nonHHDistributions.starBuckets.map((b) => b.count), 1);
        const maxNorm = Math.max(...nonHHDistributions.normalizedBuckets.map((b) => b.count), 1);

        return (
            <article
                className="page-sheet"
                style={{ borderTop: "3px solid var(--color-secondary)" }}
            >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <span
                        className="text-xs uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                        style={{
                            background: "color-mix(in srgb, var(--color-secondary) 16%, var(--paper-raised))",
                            color: "var(--color-secondary)",
                            border: "1px solid var(--app-border)",
                        }}
                    >
                        02 · {hasHH ? "Head vs. Heart" : "Rating Pulse"}
                    </span>
                    <span className="text-xs" style={{ color: "var(--app-muted)" }}>
                        {activeYear}
                    </span>
                </div>

                <h2 className="text-3xl sm:text-4xl m-0" style={{ fontFamily: "var(--font-hand)" }}>
                    {hasHH ? `Head vs. Heart of ${activeYear}` : `Your ${activeYear} Ratings`}
                </h2>

                {hasHH ? (
                    <>
                        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-6 items-center mt-5">
                            <div className="flex flex-col gap-4">
                                <div
                                    className="rounded-xl p-4 flex items-center gap-3.5"
                                    style={{
                                        background: "var(--paper-raised)",
                                        border: "1px solid var(--app-border)",
                                    }}
                                >
                                    <span
                                        className="text-4xl leading-none"
                                        aria-hidden="true"
                                        style={{ color: "var(--color-primary)" }}
                                    >
                                        {wrapped.stats.personality.icon}
                                    </span>
                                    <div>
                                        <p className="text-xs uppercase tracking-wider m-0" style={{ color: "var(--app-muted)" }}>
                                            {activeYear} Vibe
                                        </p>
                                        <h3
                                            className="text-2xl m-0 mt-0.5"
                                            style={{ fontFamily: "var(--font-hand)" }}
                                        >
                                            {wrapped.stats.personality.title}
                                        </h3>
                                        <p className="margin-note text-sm m-0 mt-0.5">
                                            {wrapped.stats.headHeartInsight}
                                        </p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div
                                        className="rounded-xl p-3.5"
                                        style={{
                                            background: "var(--desk)",
                                            border: "1px solid var(--app-border)",
                                        }}
                                    >
                                        <p className="text-xs m-0" style={{ color: "var(--app-muted)" }}>
                                            Head Average
                                        </p>
                                        <p
                                            className="text-3xl m-0 mt-1 leading-none"
                                            style={{
                                                fontFamily: "var(--font-hand)",
                                                color: "var(--color-secondary)",
                                            }}
                                        >
                                            {wrapped.stats.averageHead.toFixed(2)}
                                            <span className="text-base opacity-60"> / 5</span>
                                        </p>
                                        {headDelta && (
                                            <span
                                                className="inline-block mt-2 text-xs px-2 py-0.5 rounded-full"
                                                style={{
                                                    background: "var(--tape)",
                                                    color:
                                                        headDelta.tone === "up"
                                                            ? "var(--accent-videogame)"
                                                            : headDelta.tone === "down"
                                                            ? "var(--color-peach)"
                                                            : "var(--app-muted)",
                                                }}
                                            >
                                                {headDelta.text}
                                            </span>
                                        )}
                                    </div>

                                    <div
                                        className="rounded-xl p-3.5"
                                        style={{
                                            background: "var(--desk)",
                                            border: "1px solid var(--app-border)",
                                        }}
                                    >
                                        <p className="text-xs m-0" style={{ color: "var(--app-muted)" }}>
                                            Heart Average
                                        </p>
                                        <p
                                            className="text-3xl m-0 mt-1 leading-none"
                                            style={{
                                                fontFamily: "var(--font-hand)",
                                                color: "var(--color-primary)",
                                            }}
                                        >
                                            {wrapped.stats.averageHeart.toFixed(2)}
                                            <span className="text-base opacity-60"> / 5</span>
                                        </p>
                                        {heartDelta && (
                                            <span
                                                className="inline-block mt-2 text-xs px-2 py-0.5 rounded-full"
                                                style={{
                                                    background: "var(--tape)",
                                                    color:
                                                        heartDelta.tone === "up"
                                                            ? "var(--accent-videogame)"
                                                            : heartDelta.tone === "down"
                                                            ? "var(--color-peach)"
                                                            : "var(--app-muted)",
                                                }}
                                            >
                                                {heartDelta.text}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                                    <span className="margin-note">
                                        Most common: <strong style={{ color: "var(--app-text)" }}>{wrapped.stats.hotZone}</strong>
                                    </span>
                                    <span className="margin-note">
                                        Empty corners: <strong style={{ color: "var(--app-text)" }}>{wrapped.stats.voidZone}</strong>
                                    </span>
                                </div>
                            </div>

                            <div className="flex flex-col items-center pl-7 pb-6 pt-1">
                                <TasteGalaxy entries={wrapped.stats.hhEntries} />
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="mt-5 flex flex-col gap-5">
                        <div className="stats-grid">
                            <StatCard
                                label="Average score"
                                value={
                                    wrapped.stats.ratedCount > 0
                                        ? `${wrapped.stats.averageRating.toFixed(1)} / 5`
                                        : "—"
                                }
                                detail={
                                    wrapped.stats.ratedCount > 0
                                        ? `across ${wrapped.stats.ratedCount} rated`
                                        : "unrated year"
                                }
                            />
                            <StatCard
                                label="Rated titles"
                                value={wrapped.stats.ratedCount.toString()}
                                detail={`of ${wrapped.uniqueCount} logged`}
                            />
                        </div>

                        {wrapped.stats.ratedCount === 0 ? (
                            <div
                                className="rounded-xl p-5 text-center"
                                style={{
                                    background: "var(--desk)",
                                    border: "1px solid var(--app-border)",
                                }}
                            >
                                <p className="margin-note m-0 text-lg">
                                    You kept {activeYear} score-free — pure journal memories, no numbers needed.
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                {nonHHDistributions.starTotal > 0 && (
                                    <div>
                                        <h3 className="stats-section-title">
                                            5-Star Ratings ({nonHHDistributions.starTotal})
                                        </h3>
                                        {nonHHDistributions.starBuckets.map((b) => (
                                            <div className="chart-bar-row" key={b.label}>
                                                <span className="text-xs">{b.label}</span>
                                                <div className="chart-bar-track">
                                                    <div
                                                        className="chart-bar-fill"
                                                        style={{
                                                            width: `${(b.count / maxStar) * 100}%`,
                                                            background: "var(--color-primary)",
                                                        }}
                                                    />
                                                </div>
                                                <strong className="text-xs">{b.count}</strong>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {(nonHHDistributions.thumbsUp > 0 || nonHHDistributions.thumbsDown > 0) && (
                                    <div>
                                        <h3 className="stats-section-title">Thumbs</h3>
                                        <div className="flex gap-3 mt-2">
                                            <div
                                                className="flex-1 rounded-xl p-3 text-center"
                                                style={{
                                                    background: "var(--desk)",
                                                    border: "1px solid var(--app-border)",
                                                }}
                                            >
                                                <p className="text-2xl m-0">👍</p>
                                                <p className="stat-number text-2xl mt-1">
                                                    {nonHHDistributions.thumbsUp}
                                                </p>
                                                <p className="stat-detail m-0">Liked</p>
                                            </div>
                                            <div
                                                className="flex-1 rounded-xl p-3 text-center"
                                                style={{
                                                    background: "var(--desk)",
                                                    border: "1px solid var(--app-border)",
                                                }}
                                            >
                                                <p className="text-2xl m-0">👎</p>
                                                <p className="stat-number text-2xl mt-1">
                                                    {nonHHDistributions.thumbsDown}
                                                </p>
                                                <p className="stat-detail m-0">Not for me</p>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {nonHHDistributions.normalizedTotal > 0 && (
                                    <div>
                                        <h3 className="stats-section-title">Score Breakdown</h3>
                                        {nonHHDistributions.normalizedBuckets.map((b) => (
                                            <div className="chart-bar-row" key={b.label}>
                                                <span className="text-xs">{b.label}</span>
                                                <div className="chart-bar-track">
                                                    <div
                                                        className="chart-bar-fill"
                                                        style={{
                                                            width: `${(b.count / maxNorm) * 100}%`,
                                                            background: "var(--color-lavender)",
                                                        }}
                                                    />
                                                </div>
                                                <strong className="text-xs">{b.count}</strong>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </article>
        );
    };

    const renderSlide3 = () => (
        <article
            className="page-sheet"
            style={{ borderTop: "3px solid var(--color-peach)" }}
        >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span
                    className="text-xs uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                    style={{
                        background: "color-mix(in srgb, var(--color-peach) 18%, var(--paper-raised))",
                        color: "var(--color-peach)",
                        border: "1px solid var(--app-border)",
                    }}
                >
                    03 · The Podium
                </span>
                <span className="text-xs" style={{ color: "var(--app-muted)" }}>
                    Top pick per category
                </span>
            </div>

            <h2 className="text-3xl sm:text-4xl m-0" style={{ fontFamily: "var(--font-hand)" }}>
                The {activeYear} Podium
            </h2>
            <p className="margin-note mt-1">
                Your highest-rated standout in every medium you explored.
            </p>

            {wrapped.podium.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 mt-5">
                    {wrapped.podium.map((item) => {
                        const scoreLabel = formatEntryScore(item.winner, item.score);
                        const accent = mediaAccent(item.type);
                        return (
                            <div
                                key={item.type}
                                className="rounded-xl p-3 flex gap-3 items-start"
                                style={{
                                    background: "var(--paper-raised)",
                                    border: "1px solid var(--app-border)",
                                    borderLeft: `3px solid ${accent}`,
                                }}
                            >
                                <div className="w-16 shrink-0">
                                    <div className="lb-poster-frame">
                                        {item.winner.posterUrl ? (
                                            <img
                                                src={item.winner.posterUrl}
                                                alt={item.winner.title}
                                                className="lb-poster-img"
                                                loading="lazy"
                                            />
                                        ) : (
                                            <div className="lb-poster-fallback">
                                                <span className="text-xl" aria-hidden="true">
                                                    {mediaEmoji(item.type)}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="min-w-0 flex-1 flex flex-col gap-1">
                                    <div className="flex items-center justify-between gap-1">
                                        <span
                                            className="text-xs font-semibold uppercase tracking-wide"
                                            style={{ color: accent }}
                                        >
                                            #1 {mediaSingular(item.type)}
                                        </span>
                                    </div>
                                    <h3
                                        className="text-xl m-0 leading-tight break-words"
                                        style={{ fontFamily: "var(--font-hand)" }}
                                    >
                                        {item.winner.title}
                                    </h3>
                                    {item.winner.creator && (
                                        <p
                                            className="text-xs m-0 truncate"
                                            style={{ color: "var(--app-muted)" }}
                                        >
                                            {item.winner.creator}
                                        </p>
                                    )}
                                    {scoreLabel && (
                                        <span
                                            className="text-xs font-semibold mt-0.5"
                                            style={{ color: "var(--color-primary)" }}
                                        >
                                            {scoreLabel}
                                        </span>
                                    )}
                                    <span className="text-[11px] mt-auto pt-1" style={{ color: "var(--app-muted)" }}>
                                        {item.count} {item.count === 1 ? mediaSingular(item.type).toLowerCase() : friendlyType(item.type)} logged
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {wrapped.stats.favorites.length > 0 && (
                <div className="mt-6 pt-5" style={{ borderTop: "1px solid var(--app-rule)" }}>
                    <h3 className="stats-section-title">
                        ★ Starred Favourites of {activeYear}
                    </h3>
                    <div className="favorites-list mt-1">
                        {wrapped.stats.favorites.map(({ entry, score }, idx) => (
                            <div className="favorite-item" key={entry._id}>
                                <span className="favorite-rank">{idx + 1}</span>
                                {entry.posterUrl ? (
                                    <img
                                        src={entry.posterUrl}
                                        alt=""
                                        className="favorite-poster"
                                        loading="lazy"
                                    />
                                ) : (
                                    <span
                                        className="favorite-poster flex items-center justify-center text-sm"
                                        style={{
                                            background: "var(--paper-raised)",
                                            border: "1px solid var(--app-border)",
                                        }}
                                        aria-hidden="true"
                                    >
                                        {mediaEmoji(entry.type)}
                                    </span>
                                )}
                                <span className="min-w-0 flex-1">
                                    <strong className="block truncate">{entry.title}</strong>
                                    <span className="text-xs opacity-65 capitalize">
                                        {friendlyType(entry.type)}
                                        {entry.creator ? ` · ${entry.creator}` : ""}
                                    </span>
                                </span>
                                {score !== null && (
                                    <span className="diary-score">{score.toFixed(1)}</span>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </article>
    );

    const renderSlide4 = () => (
        <article
            className="page-sheet"
            style={{ borderTop: "3px solid var(--color-lavender)" }}
        >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span
                    className="text-xs uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                    style={{
                        background: "color-mix(in srgb, var(--color-lavender) 18%, var(--paper-raised))",
                        color: "var(--color-lavender)",
                        border: "1px solid var(--app-border)",
                    }}
                >
                    04 · Plot Twists &amp; Highlights
                </span>
                <span className="text-xs" style={{ color: "var(--app-muted)" }}>
                    {activeYear} moments
                </span>
            </div>

            <h2 className="text-3xl sm:text-4xl m-0" style={{ fontFamily: "var(--font-hand)" }}>
                Plot Twists &amp; Highlights
            </h2>

            {!hasPlotTwists ? (
                <div
                    className="rounded-xl p-5 mt-5 text-center"
                    style={{
                        background: "var(--desk)",
                        border: "1px solid var(--app-border)",
                    }}
                >
                    <p className="margin-note m-0 text-lg">
                        Add Head &amp; Heart splits, creators, tags, or rewatches to uncover {activeYear}&apos;s plot twists!
                    </p>
                </div>
            ) : (
                <div className="flex flex-col gap-5 mt-5">
                    {(wrapped.biggestHeadOverHeart || wrapped.biggestHeartOverHead) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            {wrapped.biggestHeadOverHeart && (
                                <HighlightEntryCard
                                    kicker="Biggest Head > Heart"
                                    subtitle="Respected more than you felt"
                                    entry={wrapped.biggestHeadOverHeart.entry}
                                    accent="var(--color-secondary)"
                                    badge={`Head ${wrapped.biggestHeadOverHeart.entry.headRating} · Heart ${wrapped.biggestHeadOverHeart.entry.heartRating} (+${wrapped.biggestHeadOverHeart.gap.toFixed(1)} Head)`}
                                />
                            )}
                            {wrapped.biggestHeartOverHead && (
                                <HighlightEntryCard
                                    kicker="Biggest Heart > Head"
                                    subtitle="Loved with your whole heart"
                                    entry={wrapped.biggestHeartOverHead.entry}
                                    accent="var(--color-primary)"
                                    badge={`Heart ${wrapped.biggestHeartOverHead.entry.heartRating} · Head ${wrapped.biggestHeartOverHead.entry.headRating} (+${wrapped.biggestHeartOverHead.gap.toFixed(1)} Heart)`}
                                />
                            )}
                        </div>
                    )}

                    {wrapped.biggestGlowUp && (
                        <HighlightEntryCard
                            kicker={`Biggest ${reexperienceVerb(wrapped.biggestGlowUp.entry.type)} Glow-Up`}
                            subtitle="Grew on you the second time around"
                            entry={wrapped.biggestGlowUp.entry}
                            accent="var(--color-accent)"
                            badge={`${wrapped.biggestGlowUp.previousScore.toFixed(1)} → ${wrapped.biggestGlowUp.currentScore.toFixed(1)} (+${wrapped.biggestGlowUp.delta.toFixed(1)})`}
                        />
                    )}

                    {(wrapped.stats.journey.fastestFinish || wrapped.stats.journey.longestWishlist) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            {wrapped.stats.journey.fastestFinish && (
                                <div
                                    className="rounded-xl p-3.5"
                                    style={{
                                        background: "var(--desk)",
                                        border: "1px solid var(--app-border)",
                                    }}
                                >
                                    <p className="text-xs uppercase tracking-wider m-0" style={{ color: "var(--color-accent)" }}>
                                        ⚡ Fastest Finish
                                    </p>
                                    <p
                                        className="text-2xl m-0 mt-1"
                                        style={{ fontFamily: "var(--font-hand)" }}
                                    >
                                        {wrapped.stats.journey.fastestFinish.title}
                                    </p>
                                    <p className="margin-note text-sm m-0 mt-0.5">
                                        {wrapped.stats.journey.fastestFinish.ms < 3_600_000 ? "Finished the same day" : `Finished in ${formatDuration(wrapped.stats.journey.fastestFinish.ms)}`}
                                    </p>
                                </div>
                            )}
                            {wrapped.stats.journey.longestWishlist && (
                                <div
                                    className="rounded-xl p-3.5"
                                    style={{
                                        background: "var(--desk)",
                                        border: "1px solid var(--app-border)",
                                    }}
                                >
                                    <p className="text-xs uppercase tracking-wider m-0" style={{ color: "var(--color-peach)" }}>
                                        🕰️ Longest Wishlist Payoff
                                    </p>
                                    <p
                                        className="text-2xl m-0 mt-1"
                                        style={{ fontFamily: "var(--font-hand)" }}
                                    >
                                        {wrapped.stats.journey.longestWishlist.title}
                                    </p>
                                    <p className="margin-note text-sm m-0 mt-0.5">
                                        Waited {formatDuration(wrapped.stats.journey.longestWishlist.ms)} from wishlist to done
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {(wrapped.topCreators.length > 0 || wrapped.topTags.length > 0) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
                            {wrapped.topCreators.length > 0 && (
                                <div>
                                    <h3 className="stats-section-title">Top Creators</h3>
                                    <div className="flex flex-col gap-2 mt-2">
                                        {wrapped.topCreators.map((creator, idx) => {
                                            const maxCreatorCount = wrapped.topCreators[0]?.count ?? 1;
                                            return (
                                                <div key={creator.name} className="flex flex-col gap-1">
                                                    <div className="flex items-baseline justify-between gap-2 text-sm">
                                                        <span className="truncate">
                                                            <span
                                                                className="mr-1.5"
                                                                style={{ color: "var(--color-primary)" }}
                                                            >
                                                                {idx + 1}.
                                                            </span>
                                                            {creator.name}
                                                        </span>
                                                        <span className="text-xs shrink-0" style={{ color: "var(--app-muted)" }}>
                                                            {creator.count} {creator.count === 1 ? "title" : "titles"}
                                                        </span>
                                                    </div>
                                                    <div className="chart-bar-track !h-1.5">
                                                        <div
                                                            className="chart-bar-fill"
                                                            style={{
                                                                width: `${(creator.count / maxCreatorCount) * 100}%`,
                                                                background: "var(--color-lavender)",
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {wrapped.topTags.length > 0 && (
                                <div>
                                    <h3 className="stats-section-title">Top Tags</h3>
                                    <div className="flex flex-wrap gap-2 mt-2">
                                        {wrapped.topTags.map((item) => (
                                            <span
                                                key={item.tag}
                                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm"
                                                style={{
                                                    background: "var(--paper-raised)",
                                                    border: "1px solid var(--app-border)",
                                                }}
                                            >
                                                <span style={{ color: "var(--color-primary)" }}>#{item.tag}</span>
                                                <span className="text-xs opacity-65">{item.count}</span>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </article>
    );

    const renderSlide5 = () => (
        <article
            className="page-sheet"
            style={{ borderTop: "3px solid var(--color-accent)" }}
        >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span
                    className="text-xs uppercase tracking-wider px-2.5 py-0.5 rounded-full"
                    style={{
                        background: "color-mix(in srgb, var(--color-accent) 16%, var(--paper-raised))",
                        color: "var(--accent-videogame)",
                        border: "1px solid var(--app-border)",
                    }}
                >
                    05 · Poster Wall
                </span>
                <span className="text-xs" style={{ color: "var(--app-muted)" }}>
                    {wrapped.entries.length}{" "}
                    {wrapped.entries.length === 1 ? "title" : "titles"} in {activeYear}
                </span>
            </div>

            <h2 className="text-3xl sm:text-4xl m-0" style={{ fontFamily: "var(--font-hand)" }}>
                Your {activeYear} Poster Wall
            </h2>
            <p className="margin-note mt-1">
                Every single story that made up your {activeYear}.
            </p>

            <div className="lb-poster-grid mt-5">
                {wrapped.entries.map((entry) => {
                    const compactScore = formatCompactScore(entry);
                    return (
                        <div key={entry._id} className="lb-poster-tile cursor-default">
                            <div className="lb-poster-frame">
                                {entry.posterUrl ? (
                                    <img
                                        src={entry.posterUrl}
                                        alt={entry.title}
                                        className="lb-poster-img"
                                        loading="lazy"
                                    />
                                ) : (
                                    <div className="lb-poster-fallback">
                                        <span className="text-lg" aria-hidden="true">
                                            {mediaEmoji(entry.type)}
                                        </span>
                                        <span className="lb-poster-fallback-title">
                                            {entry.title}
                                        </span>
                                    </div>
                                )}
                                <span className={`lb-type-badge type-${entry.type}`}>
                                    <span className="lb-type-dot" />
                                    {mediaSingular(entry.type)}
                                </span>
                            </div>
                            <p
                                className="text-xs m-0 mt-1.5 w-full truncate"
                                title={entry.title}
                                style={{ color: "var(--app-text)" }}
                            >
                                {entry.title}
                            </p>
                            <div className="lb-rating-row !mt-0.5">
                                {compactScore ? (
                                    <span>{compactScore}</span>
                                ) : (
                                    <span className="opacity-45">—</span>
                                )}
                                {entry.isFavorite && (
                                    <span className="lb-fav-star" title="Favourite">
                                        ★
                                    </span>
                                )}
                                {entry.isReexperienceInYear && (
                                    <span
                                        className="text-[11px] opacity-70"
                                        title={reexperienceVerb(entry.type)}
                                    >
                                        ↺
                                    </span>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            <div
                className="mt-6 pt-5 flex flex-wrap items-center justify-between gap-3"
                style={{ borderTop: "1px solid var(--app-rule)" }}
            >
                <div className="flex flex-wrap items-center gap-2">
                    {otherYears.length > 0 && (
                        <>
                            <span className="text-xs" style={{ color: "var(--app-muted)" }}>
                                Jump to another year:
                            </span>
                            {otherYears.slice(0, 4).map((yr) => (
                                <button
                                    key={yr}
                                    type="button"
                                    onClick={() => handleSelectYear(yr)}
                                    className="lb-type-pill"
                                >
                                    {yr}
                                </button>
                            ))}
                        </>
                    )}
                </div>
                <button type="button" onClick={onBack} className="btn btn-primary btn-sm">
                    ← Return to Stats
                </button>
            </div>
        </article>
    );

    // The sheet contains every record. Bound the story to highlights so a large
    // journal never pushes the navigation beyond the viewport.
    const renderStory = () => {
        const { stats, biggestHeadOverHeart, biggestHeartOverHead, biggestGlowUp } = wrapped;
        const { fastestFinish, longestWishlist } = stats.journey;
        switch (slideIndex) {
            case 0:
                return (
                    <>
                        <h1>Your {activeYear} Wrapped</h1>
                        <div className="story-metrics">
                            <p><strong>{wrapped.totalLogEvents}</strong>logs</p>
                            <p><strong>{wrapped.activeDays}</strong>active days</p>
                            <p><strong>{wrapped.uniqueCount}</strong>titles</p>
                        </div>
                        <div className="story-months" aria-label="Logs by month">
                            {wrapped.monthCounts.map((count, idx) => (
                                <div key={idx} title={`${SHORT_MONTHS[idx]}: ${count}`}>
                                    <span>{count || ""}</span>
                                    <i style={{ height: `${count / maxMonthCount * 60}%` }} />
                                    {SHORT_MONTHS[idx][0]}
                                </div>
                            ))}
                        </div>
                        <div className="story-types">
                            {sortedTypes.map(({ type, count }) => (
                                <div className="story-row" key={type}>
                                    <span>{friendlyType(type)}</span>
                                    <span className="chart-bar-track">
                                        <span className="chart-bar-fill block" style={{ width: `${count / totalTypedCount * 100}%`, background: mediaAccent(type) }} />
                                    </span>
                                    <strong>{count}</strong>
                                </div>
                            ))}
                        </div>
                    </>
                );
            case 1:
                return stats.hhEntries.length ? (
                    <>
                        <h1>Head vs. Heart</h1>
                        <div className="story-metrics">
                            <p><strong>{stats.averageHead.toFixed(1)}</strong>Head / 5</p>
                            <p><strong>{stats.averageHeart.toFixed(1)}</strong>Heart / 5</p>
                        </div>
                        <div className="text-center">
                            <h2>{stats.personality.icon} {stats.personality.title}</h2>
                            <p>{stats.headHeartInsight}</p>
                        </div>
                        <p className="margin-note text-center">Most common pairing · {stats.hotZone}</p>
                    </>
                ) : (
                    <>
                        <h1>Your rating pulse</h1>
                        <div className="story-metrics">
                            <p><strong>{stats.ratedCount ? stats.averageRating.toFixed(1) : "—"}</strong>average / 5</p>
                            <p><strong>{stats.ratedCount}</strong>rated titles</p>
                        </div>
                        <p className="text-center">
                            {stats.ratedCount ? `You rated ${Math.round(stats.ratedCount / wrapped.uniqueCount * 100)}% of your titles.` : "No ratings this year."}
                        </p>
                    </>
                );
            case 2:
                return (
                    <>
                        <h1>The {activeYear} podium</h1>
                        {wrapped.podium.map(({ winner, type }) => (
                            <div key={type} className="story-pick">
                                {winner.posterUrl
                                    ? <img src={winner.posterUrl} alt="" />
                                    : <span aria-hidden="true">{mediaEmoji(type)}</span>}
                                <div className="min-w-0">
                                    <small style={{ color: mediaAccent(type) }}>{mediaSingular(type)}</small>
                                    <p className="truncate" title={winner.title}>{winner.title}</p>
                                </div>
                                <strong>{formatCompactScore(winner)}</strong>
                            </div>
                        ))}
                    </>
                );
            case 3: {
                const records = [
                    biggestHeadOverHeart && ["Head over heart", biggestHeadOverHeart.entry.title, `+${biggestHeadOverHeart.gap}`],
                    biggestHeartOverHead && ["Heart over head", biggestHeartOverHead.entry.title, `+${biggestHeartOverHead.gap}`],
                    biggestGlowUp && ["Biggest glow-up", biggestGlowUp.entry.title, `+${biggestGlowUp.delta.toFixed(1)}`],
                    fastestFinish && ["Fastest finish", fastestFinish.title, formatDuration(fastestFinish.ms)],
                    longestWishlist && ["Longest wait", longestWishlist.title, formatDuration(longestWishlist.ms)],
                ];
                return (
                    <>
                        <h1>Plot twists</h1>
                        {!hasPlotTwists && <p>No standout records this year.</p>}
                        <div>
                            {records.map(record => record && (
                                <div className="story-row" key={record[0]}>
                                    <small>{record[0]}</small>
                                    <span className="truncate" title={record[1]}>{record[1]}</span>
                                    <strong>{record[2]}</strong>
                                </div>
                            ))}
                        </div>
                        {wrapped.topCreators.length > 0 && (
                            <div>
                                <h2>Top creators</h2>
                                {wrapped.topCreators.slice(0, 3).map(({ name, count }, idx) => (
                                    <div className="story-row" key={name}>
                                        <small>{idx + 1}.</small>
                                        <span className="truncate">{name}</span>
                                        <strong>{count} {count === 1 ? "title" : "titles"}</strong>
                                    </div>
                                ))}
                            </div>
                        )}
                        {wrapped.topTags.length > 0 && (
                            <p className="truncate">Top tags · {wrapped.topTags.slice(0, 3).map(item => item.tag).join(" · ")}</p>
                        )}
                    </>
                );
            }
            default:
                return (
                    <>
                        <h1>Your {activeYear} poster wall</h1>
                        <div className="story-wall">
                            {wrapped.entries.slice(0, 12).map(entry => (
                                <div key={entry._id} title={entry.title}>
                                    {entry.posterUrl
                                        ? <img src={entry.posterUrl} alt={entry.title} />
                                        : <span>{mediaEmoji(entry.type)} {entry.title}</span>}
                                </div>
                            ))}
                        </div>
                        <p className="margin-note text-center">
                            {wrapped.uniqueCount > 12 ? `12 of ${wrapped.uniqueCount} titles · See all on the full sheet` : `${wrapped.uniqueCount} ${wrapped.uniqueCount === 1 ? "title" : "titles"} this year`}
                        </p>
                    </>
                );
        }
    };

    return (
        <div className={viewMode === "slides" ? "wrapped-story" : "flex flex-col gap-5 pb-12"}>
            <div className="wrapped-toolbar">
                <button type="button" onClick={onBack} className="btn btn-ghost btn-sm">← Back</button>
                <select
                    className="select select-compact"
                    aria-label="Wrapped year"
                    value={activeYear}
                    onChange={event => handleSelectYear(Number(event.target.value))}
                >
                    {availableYears.map(year => <option key={year} value={year}>{year}</option>)}
                </select>
                <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setViewMode(viewMode === "slides" ? "sheet" : "slides")}
                >
                    {viewMode === "slides" ? "Full sheet" : "Story slides"}
                </button>
            </div>
            {viewMode === "slides" ? (
                <>
                    <div className="story-progress" role="group" aria-label="Wrapped slides">
                        {SLIDE_META.map((slide, idx) => (
                            <button
                                key={slide.id}
                                type="button"
                                aria-current={idx === slideIndex ? "step" : undefined}
                                aria-label={`Slide ${idx + 1}: ${slide.label}`}
                                onClick={() => setSlideIndex(idx)}
                            />
                        ))}
                    </div>
                    <article key={`${activeYear}-${slideIndex}`} className="story-panel page-sheet" tabIndex={0}>
                        <div>{renderStory()}</div>
                    </article>
                    <nav className="flex items-center justify-between" aria-label="Slide navigation">
                        <button
                            type="button"
                            onClick={() => setSlideIndex(slideIndex - 1)}
                            disabled={slideIndex === 0}
                            className="btn btn-ghost btn-sm"
                        >
                            ← Prev
                        </button>
                        <span className="margin-note" aria-live="polite">
                            {slideIndex + 1} / {SLIDE_META.length}
                            <span className="sr-only"> · {SLIDE_META[slideIndex].label}</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setSlideIndex((slideIndex + 1) % SLIDE_META.length)}
                            className="btn btn-primary btn-sm"
                        >
                            {slideIndex === SLIDE_META.length - 1 ? "↺ Replay" : "Next →"}
                        </button>
                    </nav>
                </>
            ) : (
                <>
                    <nav className="wrapped-jump-nav" aria-label="Wrapped full sheet sections">
                        {[
                          ["wrapped-cover", "Cover & Pace"],
                          ["wrapped-ratings", "Ratings"],
                          ["wrapped-podium", "The Podium"],
                          ["wrapped-plot", "Plot Twists"],
                          ["wrapped-wall", "Poster Wall"],
                        ].map(([id, label]) => (
                            <button
                                key={id}
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                            >
                                {label}
                            </button>
                        ))}
                    </nav>
                    <div className="flex flex-col gap-5">
                        <div id="wrapped-cover">{renderSlide1()}</div>
                        <div id="wrapped-ratings">{renderSlide2()}</div>
                        <div id="wrapped-podium">{renderSlide3()}</div>
                        <div id="wrapped-plot">{renderSlide4()}</div>
                        <div id="wrapped-wall">{renderSlide5()}</div>
                    </div>
                </>
            )}
        </div>
    );
}

function HighlightEntryCard({
    kicker,
    subtitle,
    entry,
    accent,
    badge,
}: {
    kicker: string;
    subtitle: string;
    entry: MediaEntry;
    accent: string;
    badge: string;
}) {
    return (
        <div
            className="rounded-xl p-3.5 flex gap-3.5 items-start"
            style={{
                background: "var(--paper-raised)",
                border: "1px solid var(--app-border)",
                borderLeft: `3px solid ${accent}`,
            }}
        >
            <div className="w-14 shrink-0">
                <div className="lb-poster-frame">
                    {entry.posterUrl ? (
                        <img
                            src={entry.posterUrl}
                            alt={entry.title}
                            className="lb-poster-img"
                            loading="lazy"
                        />
                    ) : (
                        <div className="lb-poster-fallback">
                            <span className="text-lg" aria-hidden="true">
                                {mediaEmoji(entry.type)}
                            </span>
                        </div>
                    )}
                </div>
            </div>
            <div className="min-w-0 flex-1">
                <p
                    className="text-xs uppercase tracking-wider m-0 font-semibold"
                    style={{ color: accent }}
                >
                    {kicker}
                </p>
                <p className="text-xs italic m-0 mt-0.5" style={{ color: "var(--app-muted)" }}>
                    {subtitle}
                </p>
                <h3
                    className="text-2xl m-0 mt-1 leading-tight break-words"
                    style={{ fontFamily: "var(--font-hand)" }}
                >
                    {entry.title}
                </h3>
                {entry.creator && (
                    <p className="text-xs m-0 mt-0.5 truncate" style={{ color: "var(--app-muted)" }}>
                        {entry.creator}
                    </p>
                )}
                <span
                    className="inline-block mt-2 text-xs px-2.5 py-0.5 rounded-full font-medium"
                    style={{
                        background: "var(--desk)",
                        border: "1px solid var(--app-border)",
                        color: "var(--app-text)",
                    }}
                >
                    {badge}
                </span>
            </div>
        </div>
    );
}
