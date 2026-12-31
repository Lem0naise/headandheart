import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import { handleTabListKeyDown } from "./filterNav";
import { useModalDialog } from "./modalA11y";
import { HeadHeartDial } from "./HeadHeartDial";
import type { Id } from "../convex/_generated/dataModel";
import {
    DEFAULT_STATS_VISIBILITY,
    buildTasteGrid,
    computeJournalStats,
    computeYearLongestWeekStreak,
    countEntriesByMediaType,
    filterEntriesByMediaType,
    friendlyType,
    getAvailableYears,
    getEntriesForYear,
    getNormalizedScore,
    isHeadHeartEntry,
    type HeadHeartEntry,
    type MediaEntry,
    type MediaType,
    type MediaTypeFilter,
    type RatingSystem,
    type StatsSectionId,
    type StatsVisibility,
    type YearlyGoal,
} from "./types";

interface StatsProps {
    entries: MediaEntry[];
    ratingSystem?: RatingSystem;
    readOnly?: boolean;
    onBack: () => void;
    statsVisibility?: StatsVisibility;
    onToast?: (msg: string) => void;
}

const STATS_CONFIG_GROUPS: {
    label: string;
    items: { id: StatsSectionId; label: string }[];
}[] = [
    {
        label: "Core",
        items: [
            { id: "journalStats", label: "Journal Stats" },
            { id: "headHeart", label: "Head & Heart" },
            { id: "favourites", label: "Favourites" },
            { id: "logsOverTime", label: "Logs over time" },
        ],
    },
    {
        label: "Advanced",
        items: [
            { id: "headHeartBars", label: "Head & Heart Ratings" },
            { id: "starDistribution", label: "Rating Distribution" },
            { id: "byType", label: "By Type" },
            { id: "journey", label: "Journey & Pace" },
            { id: "vsWorld", label: "vs World" },
            { id: "releaseDecades", label: "Release Decades" },
        ],
    },
];

const STATS_SECTION_ORDER: StatsSectionId[] = STATS_CONFIG_GROUPS.flatMap((group) =>
    group.items.map((item) => item.id)
);

const STATS_SECTION_LABELS: Record<StatsSectionId, string> = Object.fromEntries(
    STATS_CONFIG_GROUPS.flatMap((group) =>
        group.items.map((item) => [item.id, item.label])
    )
) as Record<StatsSectionId, string>;

function resolveStatsVisibility(visibility?: StatsVisibility): StatsVisibility {
    return { ...DEFAULT_STATS_VISIBILITY, ...(visibility ?? {}) };
}

const GOAL_TYPE_OPTIONS: { value: "" | MediaType; label: string }[] = [
    { value: "", label: "All media" },
    { value: "movie", label: "Movies" },
    { value: "book", label: "Books" },
    { value: "tvshow", label: "TV Shows" },
    { value: "videogame", label: "Video Games" },
    { value: "boardgame", label: "Board Games" },
];

const MEDIA_FILTER_TABS: { value: MediaTypeFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "movie", label: "Movies" },
    { value: "tvshow", label: "TV" },
    { value: "book", label: "Books" },
    { value: "videogame", label: "Games" },
    { value: "boardgame", label: "Board games" },
];

function mediaAccentColor(type?: MediaType): string {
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

export function YearlyGoalsSection({
    entries,
    yearlyGoals,
    readOnly = false,
    onToast,
    year,
}: {
    entries: MediaEntry[];
    yearlyGoals?: YearlyGoal[];
    readOnly?: boolean;
    onToast?: (msg: string) => void;
    year?: number;
}) {
    const currentYear = new Date().getFullYear();
    const allGoals = useMemo(() => yearlyGoals ?? [], [yearlyGoals]);
    const yearOptions = useMemo(() => {
        const years = new Set<number>([year ?? currentYear]);
        if (readOnly) {
            for (const goal of allGoals) years.add(goal.year);
        } else {
            for (const goal of allGoals) years.add(goal.year);
            for (const entryYear of getAvailableYears(entries)) years.add(entryYear);
        }
        return [...years].sort((a, b) => b - a);
    }, [allGoals, currentYear, entries, readOnly, year]);
    const [selectedYear, setSelectedYear] = useState<number>(() => {
        if (year !== undefined) return year;
        if (!readOnly || allGoals.some((goal) => goal.year === currentYear)) return currentYear;
        return allGoals.reduce((latest, goal) => Math.max(latest, goal.year), currentYear);
    });
    const goalYear = yearOptions.includes(selectedYear) ? selectedYear : (year ?? currentYear);
    const goalYearEntries = useMemo(
        () => getEntriesForYear(entries, goalYear),
        [entries, goalYear]
    );
    const activeYearGoals = useMemo(
        () => allGoals.filter((g) => g.year === goalYear),
        [allGoals, goalYear]
    );

    const updateYearlyGoals = useMutation(api.users.updateYearlyGoals);
    const [addingGoal, setAddingGoal] = useState(false);
    const [goalType, setGoalType] = useState<"" | MediaType>("");
    const [goalTarget, setGoalTarget] = useState("24");
    const [savingGoal, setSavingGoal] = useState(false);
    const [goalError, setGoalError] = useState<string | null>(null);

    if (readOnly && allGoals.length === 0) return null;

    const handleSaveGoal = async (e: React.FormEvent) => {
        e.preventDefault();
        setGoalError(null);
        const parsedTarget = Number.parseInt(goalTarget, 10);
        if (!Number.isInteger(parsedTarget) || parsedTarget < 1 || parsedTarget > 9999) {
            setGoalError("Enter a whole number between 1 and 9999.");
            return;
        }
        const typeVal = goalType === "" ? undefined : goalType;
        const nextGoals: YearlyGoal[] = [
            ...allGoals.filter((g) => !(g.year === goalYear && g.type === typeVal)),
            { year: goalYear, target: parsedTarget, ...(typeVal ? { type: typeVal } : {}) },
        ];
        if (nextGoals.length > 24) {
            setGoalError("You can save up to 24 goals across all years.");
            return;
        }
        setSavingGoal(true);
        try {
            await updateYearlyGoals({ yearlyGoals: nextGoals });
            setAddingGoal(false);
            setGoalType("");
            setGoalTarget("24");
            onToast?.(`Goal saved for ${goalYear}`);
        } catch (err) {
            const msg =
                err instanceof ConvexError
                    ? String(err.data)
                    : err instanceof Error
                    ? err.message
                    : "Couldn't save goal.";
            setGoalError(msg);
        } finally {
            setSavingGoal(false);
        }
    };

    const handleDeleteGoal = async (goal: YearlyGoal) => {
        setSavingGoal(true);
        setGoalError(null);
        try {
            const nextGoals = allGoals.filter(
                (g) => !(g.year === goal.year && g.type === goal.type)
            );
            await updateYearlyGoals({ yearlyGoals: nextGoals });
            onToast?.("Goal removed");
        } catch (err) {
            const msg =
                err instanceof ConvexError
                    ? String(err.data)
                    : err instanceof Error
                    ? err.message
                    : "Couldn't remove goal.";
            setGoalError(msg);
        } finally {
            setSavingGoal(false);
        }
    };

    return (
        <Section title={`${goalYear} Goals`}>
            <div className="flex flex-col gap-3.5">
                <label className="flex items-center gap-2 text-xs" style={{ color: "var(--app-muted)" }}>
                    <span>Year</span>
                    <select
                        className="select select-compact"
                        aria-label="Goal year"
                        value={goalYear}
                        onChange={(event) => {
                            setSelectedYear(Number(event.target.value));
                            setAddingGoal(false);
                            setGoalError(null);
                        }}
                    >
                        {yearOptions.map((optionYear) => (
                            <option key={optionYear} value={optionYear}>
                                {optionYear}
                            </option>
                        ))}
                    </select>
                </label>
                {activeYearGoals.length === 0 ? (
                    <p className="margin-note">
                        {readOnly
                            ? `No goals set for ${goalYear}.`
                            : `Set a calm, zero-guilt pace for ${goalYear} — track a media type or your total journal.`}
                    </p>
                ) : (
                    <div className="flex flex-col gap-3">
                        {activeYearGoals.map((goal) => {
                            const current = goal.type
                                ? goalYearEntries.filter((e) => e.type === goal.type).length
                                : goalYearEntries.length;
                            const label = goal.type ? friendlyType(goal.type) : "total titles";
                            const pct = Math.min(100, Math.round((current / Math.max(1, goal.target)) * 100));
                            const reached = current >= goal.target;
                            const accent = mediaAccentColor(goal.type);

                            return (
                                <div
                                    key={`${goal.year}-${goal.type ?? "all"}`}
                                    className="stats-goal-row"
                                >
                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                                            <span className="text-base font-medium">
                                                <strong>{current}</strong> / {goal.target} {label} in {goal.year}
                                            </span>
                                            {reached ? (
                                                <span
                                                    className="text-xs px-2 py-0.5 rounded-full"
                                                    style={{
                                                        background: "color-mix(in srgb, var(--color-accent) 20%, transparent)",
                                                        color: "var(--accent-videogame)",
                                                    }}
                                                >
                                                    ✓ Goal reached
                                                </span>
                                            ) : (
                                                <span className="text-xs opacity-60">{pct}%</span>
                                            )}
                                        </div>
                                        {!readOnly && (
                                            <button
                                                type="button"
                                                onClick={() => void handleDeleteGoal(goal)}
                                                disabled={savingGoal}
                                                className="action-btn action-btn-danger text-base leading-none px-2 py-0.5"
                                                title={`Remove ${label} goal`}
                                                aria-label={`Remove ${label} goal`}
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>
                                    <div className="chart-bar-track !h-2">
                                        <div
                                            className="chart-bar-fill transition-all duration-300"
                                            style={{
                                                width: `${pct}%`,
                                                background: reached ? "var(--color-accent)" : accent,
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {!readOnly && (
                    <div className="pt-1">
                        {!addingGoal ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setAddingGoal(true);
                                    setGoalError(null);
                                }}
                                className="btn btn-ghost btn-sm"
                            >
                                + Add goal
                            </button>
                        ) : (
                            <form
                                onSubmit={(e) => void handleSaveGoal(e)}
                                className="flex flex-wrap items-end gap-2.5 rounded-lg p-3"
                                style={{
                                    background: "var(--desk)",
                                    border: "1px solid var(--app-border)",
                                }}
                            >
                                <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--app-muted)" }}>
                                    <span>Media type</span>
                                    <select
                                        className="select"
                                        value={goalType}
                                        onChange={(e) => setGoalType(e.target.value as "" | MediaType)}
                                        disabled={savingGoal}
                                    >
                                        {GOAL_TYPE_OPTIONS.map((opt) => (
                                            <option key={opt.value || "all"} value={opt.value}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--app-muted)" }}>
                                    <span>Target in {goalYear}</span>
                                    <input
                                        type="number"
                                        min={1}
                                        max={9999}
                                        step={1}
                                        className="input w-28"
                                        value={goalTarget}
                                        onChange={(e) => setGoalTarget(e.target.value)}
                                        disabled={savingGoal}
                                        required
                                    />
                                </label>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="submit"
                                        className="btn btn-primary btn-sm"
                                        disabled={savingGoal}
                                    >
                                        {savingGoal ? "Saving…" : "Save"}
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        disabled={savingGoal}
                                        onClick={() => {
                                            setAddingGoal(false);
                                            setGoalError(null);
                                        }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                                {goalError && (
                                    <p className="w-full text-xs mt-1" style={{ color: "var(--color-negative)" }}>
                                        {goalError}
                                    </p>
                                )}
                            </form>
                        )}
                    </div>
                )}
            </div>
        </Section>
    );
}

export default function StatsView({
    entries,
    readOnly = false,
    onBack,
    statsVisibility,
    onToast,
}: StatsProps) {
    const currentYear = new Date().getFullYear();
    const availableYears = useMemo(() => getAvailableYears(entries), [entries]);
    const [selectedYear, setSelectedYear] = useState<number | null>(null);
    const activeYear =
        selectedYear !== null && availableYears.includes(selectedYear) ? selectedYear : null;

    const [visibility, setVisibility] = useState<StatsVisibility>(() =>
        resolveStatsVisibility(statsVisibility)
    );
    useEffect(() => {
        setVisibility(resolveStatsVisibility(statsVisibility));
    }, [statsVisibility]);

    const [configOpen, setConfigOpen] = useState(false);
    const [isDesktop, setIsDesktop] = useState<boolean>(() => {
        if (typeof window === "undefined") return true;
        if (typeof window.matchMedia === "function") {
            return window.matchMedia("(min-width: 640px)").matches;
        }
        return window.innerWidth >= 640;
    });
    useEffect(() => {
        const update = () => {
            if (typeof window.matchMedia === "function") {
                setIsDesktop(window.matchMedia("(min-width: 640px)").matches);
            } else {
                setIsDesktop(window.innerWidth >= 640);
            }
        };
        const mediaQuery =
            typeof window.matchMedia === "function"
                ? window.matchMedia("(min-width: 640px)")
                : null;
        update();
        window.addEventListener("resize", update);
        mediaQuery?.addEventListener?.("change", update);
        return () => {
            window.removeEventListener("resize", update);
            mediaQuery?.removeEventListener?.("change", update);
        };
    }, []);

    const configAnchorRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        if (!configOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setConfigOpen(false);
        };
        const handleOutsideMouseDown = (e: MouseEvent) => {
            if (!isDesktop) return;
            if (configAnchorRef.current && !configAnchorRef.current.contains(e.target as Node)) {
                setConfigOpen(false);
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("mousedown", handleOutsideMouseDown);
        document.addEventListener("click", handleOutsideMouseDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("mousedown", handleOutsideMouseDown);
            document.removeEventListener("click", handleOutsideMouseDown);
        };
    }, [configOpen, isDesktop]);

    const [showAdvanced, setShowAdvanced] = useState(false);
    const isVsWorldVisible = Boolean(visibility.vsWorld || showAdvanced);

    const filteredEntries = useMemo(
        () => (activeYear === null ? entries : getEntriesForYear(entries, activeYear)),
        [entries, activeYear]
    );

    const stats = useMemo(() => computeJournalStats(filteredEntries), [filteredEntries]);
    const [hhMediaFilter, setHhMediaFilter] = useState<MediaTypeFilter>("all");
    const filteredHhEntries = useMemo(
        () => filterEntriesByMediaType(stats.hhEntries, hhMediaFilter),
        [stats.hhEntries, hhMediaFilter]
    );
    const hhSectionStats = useMemo(
        () => (hhMediaFilter === "all" ? stats : computeJournalStats(filteredHhEntries)),
        [hhMediaFilter, stats, filteredHhEntries]
    );
    const worldComparison = useWorldComparison(filteredEntries, isVsWorldVisible);

    const updateVisibilitySettings = useMutation(api.users.updateUserSettings);
    const handleToggleVisibility = (id: StatsSectionId, checked: boolean) => {
        if (readOnly) return;
        const previous = visibility;
        const next = { ...visibility, [id]: checked };
        setVisibility(next);
        void updateVisibilitySettings({ statsVisibility: next }).catch((err) => {
            setVisibility(previous);
            const msg =
                err instanceof ConvexError
                    ? String(err.data)
                    : err instanceof Error
                    ? err.message
                    : "Couldn't save stats settings.";
            onToast?.(msg || "Couldn't save stats settings.");
        });
    };
    const handleResetVisibility = () => {
        if (readOnly) return;
        const previous = visibility;
        const next = { ...DEFAULT_STATS_VISIBILITY };
        setVisibility(next);
        void updateVisibilitySettings({ statsVisibility: next }).catch((err) => {
            setVisibility(previous);
            const msg =
                err instanceof ConvexError
                    ? String(err.data)
                    : err instanceof Error
                    ? err.message
                    : "Couldn't reset stats settings.";
            onToast?.(msg || "Couldn't reset stats settings.");
        });
    };

    const scaleDistributions = useMemo(() => {
        const starBuckets = Array.from({ length: 10 }, (_, idx) => ({
            label: `${((idx + 1) * 0.5).toFixed(idx % 2 === 0 ? 1 : 0)}★`,
            count: 0,
        }));
        let starTotal = 0;
        for (const e of filteredEntries) {
            if (e.ratingSystem === "stars_5" && e.rating != null && e.rating > 0) {
                const slot = Math.min(9, Math.max(0, Math.round(e.rating * 2) - 1));
                starBuckets[slot].count++;
                starTotal++;
            } else if ((e.ratingSystem as string) === "score_10" && e.rating != null && e.rating >= 1) {
                const slot = Math.min(9, Math.max(0, Math.round(e.rating) - 1));
                starBuckets[slot].count++;
                starTotal++;
            }
        }
        return { starBuckets, starTotal };
    }, [filteredEntries]);

    const applicableSections: Record<StatsSectionId, boolean> = {
        journalStats: entries.length > 0,
        headHeart: stats.hhEntries.length > 0,
        favourites: stats.favorites.length > 0,
        logsOverTime: entries.length > 0,
        headHeartBars: stats.hhEntries.length > 0,
        starDistribution: scaleDistributions.starTotal > 0,
        byType: stats.perType.length > 0,
        journey: stats.journey.hasAny,
        vsWorld: stats.ratedCount > 0,
        releaseDecades: stats.releaseDecades.length > 0,
    };
    const hiddenApplicable = STATS_SECTION_ORDER.filter(
        (id) => !visibility[id] && applicableSections[id]
    );
    const visibleMainSections = STATS_SECTION_ORDER.filter(
        (id) => id !== "journalStats" && visibility[id] && applicableSections[id]
    );

    const summaryGrid = (
        <div className="stats-grid">
            <StatCard
                label="Finished"
                value={stats.total.toString()}
                detail={activeYear !== null ? `in ${activeYear}` : "entries"}
            />
            <RatingSummary stats={stats} />
            <StatCard label="Top type" value={stats.topTypeLabel} detail={`${stats.topTypeCount} logged`} />
            <StatCard
                label={activeYear !== null && activeYear !== currentYear ? "Best streak" : "Streak"}
                value={`${
                    activeYear !== null && activeYear !== currentYear
                        ? computeYearLongestWeekStreak(entries, activeYear)
                        : stats.currentStreak
                }`}
                detail="weeks"
            />
        </div>
    );

    const renderSection = (id: StatsSectionId): React.ReactNode => {
        switch (id) {
            case "journalStats":
                return <Section title="Journal Stats">{summaryGrid}</Section>;
            case "headHeart":
                return (
                    <Section title="Head & Heart">
                        <MediaTypeFilterBar
                            entries={stats.hhEntries}
                            value={hhMediaFilter}
                            onChange={setHhMediaFilter}
                            ariaLabel="Filter Head & Heart section by media type"
                        />
                        {filteredHhEntries.length === 0 ? (
                            <p className="margin-note py-4">
                                {activeYear !== null
                                    ? `No Head & Heart ratings for ${friendlyType(hhMediaFilter)} in ${activeYear}.`
                                    : `No Head & Heart ratings for ${friendlyType(hhMediaFilter)} yet.`}
                            </p>
                        ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-6 items-center">
                                <div>
                                    <h3 className="stats-section-title">{hhSectionStats.personality.title}</h3>
                                    <div className="mt-4 flex items-center gap-3">
                                        <span className="text-3xl" aria-hidden="true">{hhSectionStats.personality.icon}</span>
                                        <div>
                                            <p className="font-semibold">
                                                Head {hhSectionStats.averageHead.toFixed(1)} · Heart {hhSectionStats.averageHeart.toFixed(1)}
                                            </p>
                                            <p className="margin-note">{hhSectionStats.headHeartInsight}</p>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-col items-center pl-7 pb-6 pt-1">
                                    <TasteGalaxy entries={filteredHhEntries} />
                                </div>
                            </div>
                        )}
                    </Section>
                );
            case "headHeartBars":
                return (
                    <Section title="Head & Heart Ratings">
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                            <RatingDistribution title="Head" counts={hhSectionStats.headDistribution} color="var(--color-secondary)" />
                            <RatingDistribution title="Heart" counts={hhSectionStats.heartDistribution} color="var(--color-primary)" />
                        </div>
                    </Section>
                );
            case "starDistribution":
                return (
                    <Section title="Rating Distribution">
                        <div className="grid grid-cols-1 gap-8">
                            <BucketDistribution
                                title={`5-Star Ratings (${scaleDistributions.starTotal})`}
                                buckets={scaleDistributions.starBuckets}
                                color="var(--color-primary)"
                            />
                        </div>
                    </Section>
                );
            case "byType":
                return (
                    <Section title="By Type">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                            {stats.perType.slice().sort((a, b) => b.count - a.count).map((media) => (
                                <div key={media.type}>
                                    <div className="flex items-baseline justify-between gap-3">
                                        <h3 className="stats-section-title capitalize">{friendlyType(media.type)}</h3>
                                        <span className="text-sm opacity-60">{media.count} logged</span>
                                    </div>
                                    {media.best && <p className="margin-note">Top: {media.best}</p>}
                                    {media.hhCount > 0 && (
                                        <div className="mt-3 grid grid-cols-[4rem_1fr] gap-2.5 text-xs items-center">
                                            <span>Head {media.avgHead.toFixed(1)}</span>
                                            <div className="chart-bar-track">
                                                <div className="chart-bar-fill" style={{ width: `${media.avgHead * 20}%`, background: "var(--color-secondary)" }} />
                                            </div>
                                            <span>Heart {media.avgHeart.toFixed(1)}</span>
                                            <div className="chart-bar-track">
                                                <div className="chart-bar-fill" style={{ width: `${media.avgHeart * 20}%`, background: "var(--color-primary)" }} />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </Section>
                );
            case "favourites":
                return (
                    <Section title="Favourites">
                        <div className="favorites-list">
                            {stats.favorites.map(({ entry, score }, index) => (
                                <div className="favorite-item" key={entry._id}>
                                    <span className="favorite-rank">{index + 1}</span>
                                    {entry.posterUrl && <img src={entry.posterUrl} alt="" className="favorite-poster" loading="lazy" decoding="async" />}
                                    <span className="min-w-0 flex-1">
                                        <strong className="block truncate">{entry.title}</strong>
                                        <span className="text-xs opacity-65 capitalize">{friendlyType(entry.type)}</span>
                                    </span>
                                    {isHeadHeartEntry(entry) ? (
                                        <HeadHeartDial
                                            head={entry.headRating}
                                            heart={entry.heartRating}
                                            size={32}
                                        />
                                    ) : (
                                        score !== null && <span className="diary-score">{score.toFixed(1)}</span>
                                    )}
                                </div>
                            ))}
                        </div>
                    </Section>
                );
            case "journey":
                return (
                    <Section title="Journey &amp; Pace">
                        <div className="stats-grid">
                            {stats.journey.avgFinishMs !== null && (
                                <StatCard
                                    label="Avg to finish"
                                    value={formatDuration(stats.journey.avgFinishMs)}
                                    detail={`across ${stats.journey.finishCount} tracked`}
                                />
                            )}
                            {stats.journey.avgWishlistMs !== null && (
                                <StatCard
                                    label="Avg wishlist wait"
                                    value={formatDuration(stats.journey.avgWishlistMs)}
                                    detail={`across ${stats.journey.wishlistCount} tracked`}
                                />
                            )}
                            {stats.journey.fastestFinish && (
                                <StatCard
                                    label="Fastest finish"
                                    value={formatDuration(stats.journey.fastestFinish.ms)}
                                    detail={stats.journey.fastestFinish.title}
                                />
                            )}
                            {stats.journey.longestWishlist && (
                                <StatCard
                                    label="Longest wishlist → done"
                                    value={formatDuration(stats.journey.longestWishlist.ms)}
                                    detail={stats.journey.longestWishlist.title}
                                />
                            )}
                        </div>
                        {stats.journey.byType.length > 0 && (
                            <div className="mt-5">
                                <p className="margin-note mb-2">Mean time to finish by media type</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {stats.journey.byType.map((row) => (
                                        <div
                                            key={row.type}
                                            className="flex items-baseline justify-between gap-2 py-1.5 border-b"
                                            style={{ borderColor: "var(--app-rule)" }}
                                        >
                                            <span className="capitalize text-sm">{friendlyType(row.type)}</span>
                                            <span className="text-sm opacity-80">
                                                <strong>{formatDuration(row.avgMs)}</strong>{" "}
                                                <span className="opacity-60 text-xs">({row.count})</span>
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        {stats.journey.longestInProgress && (
                            <p className="margin-note mt-4">
                                Longest in progress: <strong>{stats.journey.longestInProgress.title}</strong> ({formatDuration(stats.journey.longestInProgress.ms)})
                            </p>
                        )}
                    </Section>
                );
            case "logsOverTime":
                return (
                    <Section title={activeYear !== null ? `Logs over time (${activeYear})` : "Logs over time"}>
                        <ContributionGraph entries={entries} year={activeYear ?? undefined} />
                    </Section>
                );
            case "releaseDecades": {
                const highestDecade = Math.max(...stats.releaseDecades.map((row) => row.count), 1);
                const withYear = filteredEntries.filter(
                    (entry) => entry.releaseYear !== undefined
                ).length;
                return (
                    <Section title="Release Decades">
                        <p className="margin-note mb-3">
                            {withYear} of {filteredEntries.length} logged{" "}
                            {filteredEntries.length === 1 ? "title has" : "titles have"} a release year.
                            Older titles by release decade, not when you logged them.
                        </p>
                        <div>
                            {stats.releaseDecades.map((row) => (
                                <div className="chart-bar-row" key={row.decade}>
                                    <span className="text-xs">{row.label}</span>
                                    <div className="chart-bar-track">
                                        <div
                                            className="chart-bar-fill"
                                            style={{
                                                width: `${(row.count / highestDecade) * 100}%`,
                                                background: "var(--color-primary)",
                                            }}
                                        />
                                    </div>
                                    <strong className="text-xs">{row.count}</strong>
                                    <span className="text-xs w-20 text-right">
                                        {row.axisAverages ? (
                                            <span title={`Head and Heart averages across ${row.axisAverages.count} paired ratings`}>
                                                <span style={{ color: "var(--hh-head)" }}>H {row.axisAverages.head.toFixed(1)}</span>
                                                {" · "}
                                                <span style={{ color: "var(--hh-heart)" }}>♥ {row.axisAverages.heart.toFixed(1)}</span>
                                            </span>
                                        ) : row.averageRating !== null
                                            ? `${row.averageRating.toFixed(1)}★`
                                            : "—"}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </Section>
                );
            }
            case "vsWorld":
                return (
                    <Section title="vs World">
                        {worldComparison.loading ? (
                            <p className="margin-note">Loading…</p>
                        ) : worldComparison.compared === 0 ? (
                            <p className="margin-note">Comparisons available for rated movies, shows, and books.</p>
                        ) : (
                            <>
                                <h3 className="stats-section-title">{worldComparison.label}</h3>
                                <p className="text-sm opacity-75">{worldComparison.description}</p>
                                <p className="margin-note mt-2 text-xs">
                                    Compared {worldComparison.compared} of {worldComparison.eligibleCount} eligible rated titles
                                    {worldComparison.eligibleCount > worldComparison.sampleSize
                                        ? ` (${worldComparison.sampleSize} most recent sample)`
                                        : ""}. Movies, TV and books with a world rating are eligible; games are excluded.
                                </p>
                                <div className="stats-grid mt-4">
                                    <StatCard label="Compared" value={worldComparison.compared.toString()} detail={`of ${worldComparison.eligibleCount} eligible`} />
                                    <StatCard label="Avg gap" value={`${worldComparison.averageDifference.toFixed(1)}`} detail="points" />
                                    <StatCard label="Big gaps" value={`${worldComparison.bigDisagreements}%`} detail="≥1 point" />
                                </div>
                                {worldComparison.details.length > 0 && (
                                    <div className="world-compare-details mt-4">
                                        {worldComparison.details.slice(0, 8).map((row) => (
                                            <div key={row.title} className="world-compare-detail-row">
                                                <span className="min-w-0 truncate">{row.title}</span>
                                                <span className="text-xs opacity-75">
                                                    You {isHeadHeartEntry(row.entry)
                                                        ? <HeadHeartDial head={row.entry.headRating} heart={row.entry.heartRating} size={36} />
                                                        : row.score.toFixed(1)} · World {row.global.toFixed(1)} ·{" "}
                                                    <strong>{row.diff > 0 ? "+" : ""}{row.diff.toFixed(1)}</strong>
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                    </Section>
                );
            default:
                return null;
        }
    };

    const configPanel = (
        <>
            <p className="margin-note" style={{ marginTop: 0 }}>
                Choose which sections appear on your main Stats page. Unchecked sections stay tucked inside Advanced stats.
            </p>
            {STATS_CONFIG_GROUPS.map((group) => (
                <Fragment key={group.label}>
                    <p className="stats-config-group-label">{group.label}</p>
                    {group.items.map((item) => (
                        <label key={item.id} className="stats-config-item">
                            <input
                                type="checkbox"
                                checked={visibility[item.id]}
                                onChange={(e) => handleToggleVisibility(item.id, e.target.checked)}
                            />
                            <span>{item.label}</span>
                        </label>
                    ))}
                </Fragment>
            ))}
            <p className="stats-config-note">
                Only changes your own Stats page. To hide sections from other people, adjust Profile &amp; privacy in Settings.
            </p>
            <div className="stats-config-footer">
                <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleResetVisibility}
                >
                    Reset to defaults
                </button>
                <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setConfigOpen(false)}
                >
                    Done
                </button>
            </div>
        </>
    );

    return (
        <div className="flex flex-col gap-5 pb-12">
            <section className="page-sheet stats-header-sheet">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-4xl">Journal Stats</h1>
                    <div className="flex flex-wrap items-center gap-2">
                        {!readOnly && (
                            <div className="stats-config-anchor" ref={configAnchorRef}>
                                <button
                                    type="button"
                                    onClick={() => setConfigOpen((open) => !open)}
                                    className="btn btn-ghost btn-sm"
                                    aria-expanded={configOpen}
                                    aria-haspopup="dialog"
                                >
                                    Configure stats
                                </button>
                                {configOpen && isDesktop && (
                                    <div
                                        className="stats-config-popover"
                                        role="dialog"
                                        aria-label="Configure stats"
                                    >
                                        {configPanel}
                                    </div>
                                )}
                            </div>
                        )}
                        <button type="button" onClick={onBack} className="btn btn-ghost btn-sm">
                            ← Back
                        </button>
                    </div>
                </div>

                {availableYears.length > 0 && (
                    <div
                        className="lb-type-bar mt-4 !mb-0"
                        role="group"
                        aria-label="Filter stats by year"
                        onKeyDown={handleTabListKeyDown}
                    >
                        <button
                            type="button"
                            aria-pressed={activeYear === null}
                            onClick={() => { setSelectedYear(null); setHhMediaFilter("all"); }}
                            className={`lb-type-pill ${activeYear === null ? "active" : ""}`}
                        >
                            All Time
                        </button>
                        {availableYears.map((yr) => (
                            <button
                                key={yr}
                                type="button"
                                aria-pressed={activeYear === yr}
                                onClick={() => { setSelectedYear(yr); setHhMediaFilter("all"); }}
                                className={`lb-type-pill ${activeYear === yr ? "active" : ""}`}
                            >
                                {yr}
                            </button>
                        ))}
                    </div>
                )}

                {visibility.journalStats && <div className="mt-5">{summaryGrid}</div>}
            </section>

            {visibleMainSections.map((id) => (
                <Fragment key={id}>{renderSection(id)}</Fragment>
            ))}

            {filteredEntries.length === 0 && (
                <div className="empty-state">
                    <p className="empty-line">No stats yet.</p>
                    <p className="empty-sub">Log a finished title first.</p>
                </div>
            )}

            {hiddenApplicable.length > 0 && (
                <div className="stats-advanced-wrap">
                    <button
                        type="button"
                        className="stats-advanced-toggle"
                        aria-expanded={showAdvanced}
                        onClick={() => setShowAdvanced((open) => !open)}
                    >
                        {showAdvanced
                            ? "Hide advanced stats"
                            : `Advanced stats (${hiddenApplicable.length})`}
                    </button>
                    {showAdvanced ? (
                        hiddenApplicable.map((id) => (
                            <Fragment key={id}>{renderSection(id)}</Fragment>
                        ))
                    ) : (
                        <p className="stats-advanced-preview">
                            {hiddenApplicable.map((id) => STATS_SECTION_LABELS[id]).join(" · ")}
                        </p>
                    )}
                </div>
            )}

            {configOpen && !isDesktop && !readOnly && (
                <MobileStatsConfigModal onClose={() => setConfigOpen(false)}>
                    {configPanel}
                </MobileStatsConfigModal>
            )}
        </div>
    );
}

function MobileStatsConfigModal({
    onClose,
    children,
}: {
    onClose: () => void;
    children: React.ReactNode;
}) {
    const dialogRef = useModalDialog(onClose);
    return (
        <div className="modal-overlay" onClick={onClose}>
            <div
                ref={dialogRef}
                tabIndex={-1}
                className="modal-content stats-config-modal"
                role="dialog"
                aria-modal="true"
                aria-label="Configure stats"
                onClick={(e) => e.stopPropagation()}
            >
                {children}
            </div>
        </div>
    );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="page-sheet almanac-section">
            <h2 className="stats-section-title">{title}</h2>
            {children}
        </section>
    );
}

export function RatingSummary({ stats }: { stats: ReturnType<typeof computeJournalStats> }) {
    const count = stats.hhEntries.length;
    if (count) {
        return <StatCard
            label="Avg Head · Heart"
            value={`${stats.averageHead.toFixed(1)} · ${stats.averageHeart.toFixed(1)}`}
            detail={`${count} paired rating${count === 1 ? "" : "s"}`}
        />;
    }
    return <StatCard
        label="Average"
        value={stats.ratedCount > 0 ? stats.averageRating.toFixed(1) : "—"}
        detail={stats.ratedCount > 0 ? `across ${stats.ratedCount} rated` : "no ratings yet"}
    />;
}

export function StatCard({ label, value, detail }: { label: string; value: string; detail: string }) {
    return (
        <div className="stat-card">
            <p className="stat-label">{label}</p>
            <p className="stat-number">{value}</p>
            <p className="stat-detail">{detail}</p>
        </div>
    );
}

export function ContributionGraph({ entries, year }: { entries: MediaEntry[]; year?: number }) {
    const { weeks, monthLabels, totalInYear, maxDayCount } = useMemo(() => {
        const dayCounts = new Map<string, number>();
        const toDateKey = (d: Date) =>
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

        entries.forEach((entry) => {
            const primaryKey = toDateKey(new Date(entry.dateWatched));
            dayCounts.set(primaryKey, (dayCounts.get(primaryKey) ?? 0) + 1);
            if (entry.relogs) {
                entry.relogs.forEach((relog) => {
                    const relogKey = toDateKey(new Date(relog.date));
                    dayCounts.set(relogKey, (dayCounts.get(relogKey) ?? 0) + 1);
                });
            }
        });

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const weekColumns: { date: Date; key: string; count: number; isFuture: boolean }[][] = [];
        const months: { colIndex: number; label: string }[] = [];
        let total = 0;
        let maxCount = 0;

        if (year !== undefined) {
            const jan1 = new Date(year, 0, 1);
            const dec31 = new Date(year, 11, 31);
            const gridStart = new Date(jan1);
            gridStart.setDate(jan1.getDate() - jan1.getDay());
            const gridEnd = new Date(dec31);
            gridEnd.setDate(dec31.getDate() + (6 - dec31.getDay()));

            const cursor = new Date(gridStart);
            let w = 0;
            while (cursor <= gridEnd) {
                const col: { date: Date; key: string; count: number; isFuture: boolean }[] = [];
                for (let d = 0; d < 7; d++) {
                    const cellDate = new Date(cursor);
                    const key = toDateKey(cellDate);
                    const isOutOfYear = cellDate.getFullYear() !== year;
                    const count = isOutOfYear ? 0 : (dayCounts.get(key) ?? 0);
                    if (!isOutOfYear) {
                        total += count;
                        if (count > maxCount) maxCount = count;
                        if (cellDate.getDate() === 1) {
                            months.push({
                                colIndex: w,
                                label: cellDate.toLocaleDateString(undefined, { month: "short" }),
                            });
                        }
                    }
                    col.push({ date: cellDate, key, count, isFuture: isOutOfYear });
                    cursor.setDate(cursor.getDate() + 1);
                }
                weekColumns.push(col);
                w++;
            }
        } else {
            // Rolling 52 weeks back from Sunday of current week
            const start = new Date(today);
            start.setDate(today.getDate() - today.getDay() - 52 * 7);

            let lastMonth = -1;
            const cursor = new Date(start);
            for (let w = 0; w < 53; w++) {
                const col: { date: Date; key: string; count: number; isFuture: boolean }[] = [];
                for (let d = 0; d < 7; d++) {
                    const cellDate = new Date(cursor);
                    const key = toDateKey(cellDate);
                    const isFuture = cellDate > today;
                    const count = isFuture ? 0 : (dayCounts.get(key) ?? 0);
                    if (!isFuture) {
                        total += count;
                        if (count > maxCount) maxCount = count;
                    }
                    if (d === 0 && cellDate.getMonth() !== lastMonth && !isFuture) {
                        months.push({
                            colIndex: w,
                            label: cellDate.toLocaleDateString(undefined, { month: "short" }),
                        });
                        lastMonth = cellDate.getMonth();
                    }
                    col.push({ date: cellDate, key, count, isFuture });
                    cursor.setDate(cursor.getDate() + 1);
                }
                weekColumns.push(col);
            }
        }

        return { weeks: weekColumns, monthLabels: months, totalInYear: total, maxDayCount: maxCount };
    }, [entries, year]);

    const getLevel = (count: number) => {
        if (count <= 0) return 0;
        if (maxDayCount <= 1) return 4;
        const ratio = count / maxDayCount;
        if (ratio <= 0.25) return 1;
        if (ratio <= 0.5) return 2;
        if (ratio <= 0.75) return 3;
        return 4;
    };

    const graphRef = useRef<HTMLDivElement | null>(null);
    const cellRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
    const [activeCellKey, setActiveCellKey] = useState<string | null>(null);
    const [hoveredCell, setHoveredCell] = useState<{
        dateLabel: string;
        count: number;
        left: number;
        top: number;
    } | null>(null);

    // Pick a single default focusable cell (latest non-future day) so the grid is 1 Tab stop
    const defaultCellKey = useMemo(() => {
        for (let w = weeks.length - 1; w >= 0; w--) {
            for (let d = weeks[w].length - 1; d >= 0; d--) {
                if (!weeks[w][d].isFuture) return weeks[w][d].key;
            }
        }
        return null;
    }, [weeks]);

    const rovingCellKey =
        activeCellKey && weeks.some((col) => col.some((c) => !c.isFuture && c.key === activeCellKey))
            ? activeCellKey
            : defaultCellKey;

    const showTooltip = (
        el: HTMLSpanElement,
        dateLabel: string,
        count: number
    ) => {
        const graphEl = graphRef.current;
        if (!graphEl) return;
        const graphRect = graphEl.getBoundingClientRect();
        const cellRect = el.getBoundingClientRect();
        const rawLeft = cellRect.left - graphRect.left + cellRect.width / 2;
        const clampedLeft = Math.max(72, Math.min(graphRect.width - 72, rawLeft));
        const top = cellRect.top - graphRect.top - 8;
        setHoveredCell({ dateLabel, count, left: clampedLeft, top });
    };

    const handleCellKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>, wIdx: number, dIdx: number) => {
        let nextW = wIdx;
        let nextD = dIdx;
        if (e.key === "ArrowLeft") nextW = wIdx - 1;
        else if (e.key === "ArrowRight") nextW = wIdx + 1;
        else if (e.key === "ArrowUp") nextD = dIdx - 1;
        else if (e.key === "ArrowDown") nextD = dIdx + 1;
        else if (e.key === "Escape") {
            setHoveredCell(null);
            e.currentTarget.blur();
            return;
        } else {
            return;
        }
        e.preventDefault();
        if (nextD < 0) {
            nextW -= 1;
            nextD = 6;
        } else if (nextD > 6) {
            nextW += 1;
            nextD = 0;
        }
        const target = weeks[nextW]?.[nextD];
        if (!target || target.isFuture) return;
        setActiveCellKey(target.key);
        cellRefs.current.get(target.key)?.focus();
    };

    const summaryText =
        year !== undefined
            ? `${totalInYear} logged in ${year}`
            : `${totalInYear} ${totalInYear === 1 ? "entry" : "entries"} logged in the last year`;

    return (
        <div className="contrib-wrapper">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <p className="margin-note">{summaryText}</p>
                <div className="contrib-legend" aria-hidden="true">
                    <span>Less</span>
                    {[0, 1, 2, 3, 4].map((lvl) => (
                        <span key={lvl} className={`contrib-cell contrib-level-${lvl}`} />
                    ))}
                    <span>More</span>
                </div>
            </div>

            <div className="contrib-scroll">
                <div
                    className="contrib-graph"
                    ref={graphRef}
                    onMouseLeave={() => setHoveredCell(null)}
                >
                    {hoveredCell && (
                        <div
                            className="contrib-tooltip"
                            role="tooltip"
                            style={{ left: `${hoveredCell.left}px`, top: `${hoveredCell.top}px` }}
                        >
                            <strong>
                                {hoveredCell.count} {hoveredCell.count === 1 ? "item" : "items"} logged
                            </strong>
                            <span className="contrib-tooltip-date">{hoveredCell.dateLabel}</span>
                        </div>
                    )}

                    <div className="contrib-months" aria-hidden="true">
                        <div className="contrib-months-track" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
                            {weeks.map((_, colIdx) => {
                                const m = monthLabels.find((item) => item.colIndex === colIdx);
                                return (
                                    <span key={colIdx} className="contrib-month-label">
                                        {m ? m.label : ""}
                                    </span>
                                );
                            })}
                        </div>
                    </div>

                    <div className="contrib-body">
                        <div className="contrib-grid" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
                            {weeks.map((col, wIdx) => (
                                <div className="contrib-col" key={wIdx}>
                                    {col.map((cell, dIdx) => {
                                        const level = cell.isFuture ? -1 : getLevel(cell.count);
                                        const dateLabel = cell.date.toLocaleDateString(undefined, {
                                            month: "short",
                                            day: "numeric",
                                            year: "numeric",
                                        });
                                        const ariaLabel = cell.isFuture
                                            ? undefined
                                            : `${cell.count} ${cell.count === 1 ? "item" : "items"} logged on ${dateLabel}`;
                                        return (
                                            <span
                                                key={cell.key}
                                                ref={
                                                    cell.isFuture
                                                        ? undefined
                                                        : (el) => {
                                                              if (el) cellRefs.current.set(cell.key, el);
                                                              else cellRefs.current.delete(cell.key);
                                                          }
                                                }
                                                className={`contrib-cell ${level === -1 ? "contrib-future" : `contrib-level-${level}`}`}
                                                aria-label={ariaLabel}
                                                tabIndex={
                                                    cell.isFuture
                                                        ? undefined
                                                        : cell.key === rovingCellKey
                                                          ? 0
                                                          : -1
                                                }
                                                onKeyDown={
                                                    cell.isFuture
                                                        ? undefined
                                                        : (e) => handleCellKeyDown(e, wIdx, dIdx)
                                                }
                                                onMouseEnter={
                                                    cell.isFuture
                                                        ? undefined
                                                        : (e) => showTooltip(e.currentTarget, dateLabel, cell.count)
                                                }
                                                onFocus={
                                                    cell.isFuture
                                                        ? undefined
                                                        : (e) => {
                                                              setActiveCellKey(cell.key);
                                                              showTooltip(e.currentTarget, dateLabel, cell.count);
                                                          }
                                                }
                                                onBlur={cell.isFuture ? undefined : () => setHoveredCell(null)}
                                            />
                                        );
                                    })}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function RatingDistribution({ title, counts, color }: { title: string; counts: number[]; color: string }) {
    const highest = Math.max(...counts, 1);
    return (
        <div>
            <h3 className="stats-section-title">{title}</h3>
            {counts.map((count, index) => (
                <div className="chart-bar-row" key={index}>
                    <span className="text-xs">{index} / 5</span>
                    <div className="chart-bar-track">
                        <div className="chart-bar-fill" style={{ width: `${(count / highest) * 100}%`, background: color }} />
                    </div>
                    <strong className="text-xs">{count}</strong>
                </div>
            ))}
        </div>
    );
}

function BucketDistribution({
    title,
    buckets,
    color,
}: {
    title: string;
    buckets: { label: string; count: number }[];
    color: string;
}) {
    const highest = Math.max(...buckets.map((b) => b.count), 1);
    return (
        <div>
            <h3 className="stats-section-title">{title}</h3>
            {buckets.map((bucket) => (
                <div className="chart-bar-row" key={bucket.label}>
                    <span className="text-xs">{bucket.label}</span>
                    <div className="chart-bar-track">
                        <div className="chart-bar-fill" style={{ width: `${(bucket.count / highest) * 100}%`, background: color }} />
                    </div>
                    <strong className="text-xs">{bucket.count}</strong>
                </div>
            ))}
        </div>
    );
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

export function MediaTypeFilterBar({
    entries,
    value,
    onChange,
    ariaLabel = "Filter by media type",
}: {
    entries: readonly { type: MediaType }[];
    value: MediaTypeFilter;
    onChange: (next: MediaTypeFilter) => void;
    ariaLabel?: string;
}) {
    const counts = useMemo(() => countEntriesByMediaType(entries), [entries]);

    return (
        <div
            className="lb-type-bar"
            role="group"
            aria-label={ariaLabel}
            onKeyDown={handleTabListKeyDown}
        >
            {MEDIA_FILTER_TABS.map((tab) => (
                <button
                    key={tab.value}
                    type="button"
                    aria-pressed={value === tab.value}
                    onClick={() => onChange(tab.value)}
                    className={`lb-type-pill ${value === tab.value ? "active" : ""}`}
                >
                    {tab.value !== "all" && (
                        <span
                            className="lb-type-dot shrink-0"
                            style={{ background: mediaAccentColor(tab.value) }}
                            aria-hidden="true"
                        />
                    )}
                    <span>{tab.label}</span>
                    <span className="lb-type-count">{counts[tab.value]}</span>
                </button>
            ))}
        </div>
    );
}

export function TasteGalaxy({ entries }: { entries: HeadHeartEntry[] }) {
    const grid = useMemo(() => buildTasteGrid(entries), [entries]);

    return (
        <div className="relative inline-block">
            <div className="grid grid-cols-6 gap-1 w-[240px] h-[240px]">
                {grid.rows.map((row) =>
                    row.map((cell) => {
                        const count = cell.count;
                        const intensity = grid.maxCount > 0 ? count / grid.maxCount : 0;
                        const accent =
                            cell.heart >= 3
                                ? "var(--hh-heart)"
                                : cell.heart <= 2
                                ? "var(--hh-head)"
                                : `color-mix(in srgb, var(--hh-head) 50%, var(--hh-heart))`;
                        const cellStyle =
                            count === 0
                                ? { backgroundColor: "var(--tape)", color: "transparent" }
                                : {
                                      backgroundColor: `color-mix(in srgb, ${accent} ${24 + intensity * 64}%, var(--paper-surface))`,
                                      color: intensity >= 0.45 ? "var(--desk)" : "var(--app-text)",
                                  };
                        return (
                            <button
                                key={`${cell.head}-${cell.heart}`}
                                type="button"
                                className="rounded-sm flex items-center justify-center text-xs font-bold relative group"
                                style={cellStyle}
                                title={`Head ${cell.head}, Heart ${cell.heart}: ${count} ${count === 1 ? "entry" : "entries"}`}
                                aria-label={`Head ${cell.head}, Heart ${cell.heart}: ${count} ${count === 1 ? "entry" : "entries"}`}
                            >
                                {count > 0 && count}
                                <span
                                    className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 hidden group-hover:block group-focus:block text-xs p-1 rounded whitespace-nowrap z-10 pointer-events-none"
                                    style={{ background: "var(--paper-surface)", color: "var(--app-text)", border: "1px solid var(--app-border)" }}
                                >
                                    Head {cell.head}, Heart {cell.heart} · {count} {count === 1 ? "entry" : "entries"}
                                </span>
                            </button>
                        );
                    })
                )}
            </div>
            <div className="absolute -left-7 top-1/2 -translate-y-1/2 -rotate-90 text-sm opacity-55" style={{ fontFamily: "var(--font-hand)" }}>
                Head
            </div>
            <div className="absolute bottom-[-1.5rem] left-1/2 -translate-x-1/2 text-sm opacity-55" style={{ fontFamily: "var(--font-hand)" }}>
                Heart
            </div>
        </div>
    );
}

type LinkedEntry = MediaEntry & { catalogId: Id<"catalog"> };

function useWorldComparison(entries: MediaEntry[], enabled = true) {
    const getGlobalRatings = useAction(api.lookup.getGlobalRatings);

    const candidates = useMemo(
        () =>
            [...entries]
                .filter(
                    (entry) =>
                        (entry.type === "movie" ||
                            entry.type === "tvshow" ||
                            entry.type === "book") &&
                        getNormalizedScore(entry) !== null
                )
                .sort((a, b) => b.dateWatched - a.dateWatched)
                .slice(0, 12),
        [entries]
    );

    const linkedEntries = useMemo<LinkedEntry[]>(
        () => candidates.filter((entry): entry is LinkedEntry => entry.catalogId !== undefined),
        [candidates]
    );
    const unlinkedEntries = useMemo(
        () => candidates.filter((entry) => entry.catalogId === undefined),
        [candidates]
    );

    // Batch-fetch world ratings for linked entries by catalogId (no title fallback).
    const linkedIds = useMemo(
        () => linkedEntries.map((entry) => entry.catalogId),
        [linkedEntries]
    );
    const linkedRatings = useQuery(
        api.catalog.ratings,
        enabled && linkedIds.length > 0 ? { ids: linkedIds } : "skip"
    );
    const globalByCatalogId = useMemo(() => {
        const map = new Map<string, number>();
        for (const row of linkedRatings ?? []) {
            if (row.globalRating !== undefined) {
                map.set(row.catalogId, row.globalRating);
            }
        }
        return map;
    }, [linkedRatings]);

    type WorldDetail = { title: string; entry: MediaEntry; score: number; global: number; diff: number };
    const linkedDetails = useMemo<WorldDetail[]>(() => {
        const details: WorldDetail[] = [];
        for (const entry of linkedEntries) {
            const score = getNormalizedScore(entry);
            if (score === null) continue;
            const global = globalByCatalogId.get(entry.catalogId);
            if (global === undefined) continue;
            details.push({ title: entry.title, entry, score, global, diff: score - global });
        }
        return details;
    }, [linkedEntries, globalByCatalogId]);

    const [legacy, setLegacy] = useState<{ entries: MediaEntry[]; details: WorldDetail[] } | null>(null);
    const unlinkedLoading = unlinkedEntries.length > 0 && legacy?.entries !== unlinkedEntries;
    const unlinkedDetails = legacy?.entries === unlinkedEntries ? legacy.details : [];

    useEffect(() => {
        if (!enabled) return;
        if (unlinkedEntries.length === 0) return;
        let cancelled = false;
        void getGlobalRatings({
            items: unlinkedEntries.map((entry) => ({ title: entry.title, type: entry.type })),
        })
            .then((results) => {
                if (cancelled) return;
                const details: WorldDetail[] = [];
                unlinkedEntries.forEach((entry, index) => {
                    const result = results[index];
                    if (!result || result.globalRating === null) return;
                    const score = getNormalizedScore(entry);
                    if (score === null) return;
                    details.push({
                        title: entry.title,
                        entry,
                        score,
                        global: result.globalRating,
                        diff: score - result.globalRating,
                    });
                });
                setLegacy({ entries: unlinkedEntries, details });
            })
            .catch(() => {
                if (!cancelled) setLegacy({ entries: unlinkedEntries, details: [] });
            });
        return () => { cancelled = true; };
    }, [enabled, unlinkedEntries, getGlobalRatings]);

    const linkedLoading = enabled && linkedIds.length > 0 && linkedRatings === undefined;
    const loading = enabled && (linkedLoading || unlinkedLoading);
    const details = [...linkedDetails, ...unlinkedDetails];
    const comparisons = details.map((row) => row.diff);
    const eligibleCount = useMemo(
        () =>
            entries.filter(
                (entry) =>
                    (entry.type === "movie" || entry.type === "tvshow" || entry.type === "book") &&
                    getNormalizedScore(entry) !== null
            ).length,
        [entries]
    );

    const averageDifference = comparisons.length
        ? comparisons.reduce((sum, d) => sum + Math.abs(d), 0) / comparisons.length
        : 0;
    const signedDifference = comparisons.length
        ? comparisons.reduce((sum, d) => sum + d, 0) / comparisons.length
        : 0;
    const bigDisagreements = comparisons.length
        ? Math.round((comparisons.filter((d) => Math.abs(d) >= 1).length / comparisons.length) * 100)
        : 0;
    const label = signedDifference > 0.25 ? "Higher than average" : signedDifference < -0.25 ? "Lower than average" : "Near average";
    const description =
        signedDifference > 0.25
            ? "Your recent ratings run above the wider crowd."
            : signedDifference < -0.25
            ? "Your recent ratings run below the wider crowd."
            : "Your recent ratings land close to the wider crowd.";

    return {
        loading,
        compared: comparisons.length,
        eligibleCount,
        sampleSize: candidates.length,
        details,
        averageDifference,
        bigDisagreements,
        label,
        description,
    };
}
