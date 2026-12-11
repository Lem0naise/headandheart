import { useEffect, useMemo, useState } from "react";
import { useAction } from "convex/react";
import { api } from "../convex/_generated/api";
import { getNormalizedScore, type MediaEntry, type RatingSystem } from "./types";

interface StatsProps {
    entries: MediaEntry[];
    ratingSystem?: RatingSystem;
    onBack: () => void;
}

type HeadHeartEntry = MediaEntry & { headRating: number; heartRating: number };

function isHeadHeartEntry(e: MediaEntry): e is HeadHeartEntry {
    return e.headRating != null && e.heartRating != null;
}

export default function StatsView({ entries, onBack }: StatsProps) {
    const stats = useStats(entries);
    const worldComparison = useWorldComparison(entries);

    return (
        <div className="flex flex-col gap-5 pb-12">
            <section className="page-sheet">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <h1 className="text-4xl">Journal Stats</h1>
                    <button onClick={onBack} className="btn btn-ghost btn-sm">← Back</button>
                </div>
                <div className="stats-grid mt-5">
                    <StatCard label="Finished" value={stats.total.toString()} detail="entries" />
                    <StatCard
                        label="Average"
                        value={stats.ratedCount > 0 ? stats.averageRating.toFixed(1) : "—"}
                        detail={stats.ratedCount > 0 ? `across ${stats.ratedCount} rated` : "no ratings yet"}
                    />
                    <StatCard label="Top type" value={stats.topTypeLabel} detail={`${stats.topTypeCount} logged`} />
                    <StatCard label="Streak" value={`${stats.currentStreak}`} detail="weeks" />
                </div>
            </section>

            {entries.length === 0 ? (
                <div className="empty-state">
                    <p className="empty-line">No stats yet.</p>
                    <p className="empty-sub">Log a finished title first.</p>
                </div>
            ) : (
                <>
                    {stats.hhEntries.length > 0 && (
                        <>
                            <Section title="Head & Heart">
                                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-6 items-center">
                                    <div>
                                        <h3 className="stats-section-title">{stats.personality.title}</h3>
                                        <div className="mt-4 flex items-center gap-3">
                                            <span className="text-3xl" aria-hidden="true">{stats.personality.icon}</span>
                                            <div>
                                                <p className="font-semibold">
                                                    Head {stats.averageHead.toFixed(1)} · Heart {stats.averageHeart.toFixed(1)}
                                                </p>
                                                <p className="margin-note">{stats.headHeartInsight}</p>
                                            </div>
                                        </div>
                                    </div>
                                    <TasteGalaxy entries={stats.hhEntries} />
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5 text-sm">
                                    <p className="margin-note">Most common: {stats.hotZone}</p>
                                    <p className="margin-note">Empty corners: {stats.voidZone}</p>
                                </div>
                            </Section>

                            <Section title="Head & Heart Ratings">
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                    <RatingDistribution title="Head" counts={stats.headDistribution} color="var(--color-secondary)" />
                                    <RatingDistribution title="Heart" counts={stats.heartDistribution} color="var(--color-primary)" />
                                </div>
                            </Section>
                        </>
                    )}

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

                    {stats.favorites.length > 0 && (
                        <Section title="Favorites">
                            <div className="favorites-list">
                                {stats.favorites.map(({ entry, score }, index) => (
                                    <div className="favorite-item" key={entry._id}>
                                        <span className="favorite-rank">{index + 1}</span>
                                        {entry.posterUrl && <img src={entry.posterUrl} alt="" className="favorite-poster" />}
                                        <span className="min-w-0 flex-1">
                                            <strong className="block truncate">{entry.title}</strong>
                                            <span className="text-xs opacity-65 capitalize">{friendlyType(entry.type)}</span>
                                        </span>
                                        <span className="diary-score">{score.toFixed(1)}</span>
                                    </div>
                                ))}
                            </div>
                        </Section>
                    )}

                    {stats.journey.hasAny && (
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
                    )}

                    <Section title="Monthly Activity">
                        <p className="margin-note mb-4">The months when your journal grew the most.</p>
                        <div className="monthly-activity-grid">
                            {stats.monthlyActivity.map((month) => (
                                <div className="chart-bar-row monthly-activity-row" key={month.key}>
                                    <span className="text-xs">{month.label}</span>
                                    <div className="chart-bar-track">
                                        <div className="chart-bar-fill" style={{ width: `${(month.count / stats.maxMonthlyCount) * 100}%` }} />
                                    </div>
                                    <strong className="text-xs">{month.count}</strong>
                                </div>
                            ))}
                        </div>
                        <p className="margin-note mt-4">Busiest month: {stats.prolificMonth.label} ({stats.prolificMonth.count})</p>
                    </Section>

                    {stats.hhEntries.length >= 2 && (
                        <Section title="Over Time">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                <div>
                                    <h3 className="stats-section-title">Head</h3>
                                    <TrendLine entries={stats.hhEntries} field="headRating" color="var(--color-secondary)" />
                                </div>
                                <div>
                                    <h3 className="stats-section-title">Heart</h3>
                                    <TrendLine entries={stats.hhEntries} field="heartRating" color="var(--color-primary)" isPercentage5={true} />
                                </div>
                            </div>
                        </Section>
                    )}

                    {stats.ratedCount > 0 && (
                        <Section title="vs World">
                            {worldComparison.loading ? (
                                <p className="margin-note">Loading…</p>
                            ) : worldComparison.compared === 0 ? (
                                <p className="margin-note">Comparisons available for rated movies, shows, and books.</p>
                            ) : (
                                <>
                                    <h3 className="stats-section-title">{worldComparison.label}</h3>
                                    <p className="text-sm opacity-75">{worldComparison.description}</p>
                                    <div className="stats-grid mt-4">
                                        <StatCard label="Compared" value={worldComparison.compared.toString()} detail="titles" />
                                        <StatCard label="Avg gap" value={`${worldComparison.averageDifference.toFixed(1)}`} detail="points" />
                                        <StatCard label="Big gaps" value={`${worldComparison.bigDisagreements}%`} detail="≥1 point" />
                                    </div>
                                </>
                            )}
                        </Section>
                    )}

                    {stats.hhEntries.length > 0 && (
                        <Section title="Scatter">
                            <p className="margin-note mb-4">Each dot is a title. Diagonal = Head equals Heart.</p>
                            <MediaScatterPlot entries={stats.hhEntries} />
                        </Section>
                    )}
                </>
            )}
        </div>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="page-sheet almanac-section">
            <h2 className="stats-section-title">{title}</h2>
            {children}
        </section>
    );
}

function StatCard({ label, value, detail }: { label: string; value: string; detail: string }) {
    return (
        <div className="stat-card">
            <p className="stat-label">{label}</p>
            <p className="stat-number">{value}</p>
            <p className="stat-detail">{detail}</p>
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

function friendlyType(type: string) {
    return type === "tvshow" ? "TV shows" : type === "videogame" ? "video games" : type === "boardgame" ? "board games" : `${type}s`;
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

function TasteGalaxy({ entries }: { entries: HeadHeartEntry[] }) {
    const grid = Array(6).fill(0).map(() => Array(6).fill(0));
    let maxCount = 0;

    entries.forEach((e) => {
        const row = 5 - Math.floor(e.headRating);
        const col = Math.floor(e.heartRating);
        if (row >= 0 && row < 6 && col >= 0 && col < 6) {
            grid[row][col]++;
            maxCount = Math.max(maxCount, grid[row][col]);
        }
    });

    return (
        <div className="relative p-2 rounded inline-block" style={{ border: "1px solid var(--app-border)" }}>
            <div className="grid grid-cols-6 gap-1 w-[240px] h-[240px]">
                {grid.map((row, rIndex) =>
                    row.map((count, cIndex) => {
                        const intensity = maxCount > 0 ? count / maxCount : 0;
                        const avgRating = ((5 - rIndex) + cIndex) / 2;
                        const hue = 20 + (avgRating / 5) * 110;
                        const cellStyle =
                            count === 0
                                ? { backgroundColor: "var(--tape)", color: "transparent" }
                                : {
                                      backgroundColor: `hsl(${hue}, ${34 + intensity * 22}%, ${76 - intensity * 22}%)`,
                                      color: "#3a2b3a",
                                  };
                        return (
                            <div
                                key={`${rIndex}-${cIndex}`}
                                className="rounded-sm flex items-center justify-center text-xs font-bold relative group"
                                style={cellStyle}
                            >
                                {count > 0 && count}
                                <div
                                    className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 hidden group-hover:block text-xs p-1 rounded whitespace-nowrap z-10 pointer-events-none"
                                    style={{ background: "var(--paper-surface)", color: "var(--app-text)", border: "1px solid var(--app-border)" }}
                                >
                                    Head: {5 - rIndex}, Heart: {cIndex}
                                </div>
                            </div>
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

function MediaScatterPlot({ entries }: { entries: HeadHeartEntry[] }) {
    const size = 300;
    const padding = 30;

    const hashId = (id: string) => {
        let h = 0;
        for (let i = 0; i < id.length; i++) {
            h = ((h << 5) - h) + id.charCodeAt(i);
            h |= 0;
        }
        return h;
    };

    const points = entries.map((e) => {
        const seed = hashId(e._id);
        const jitterX = ((seed % 100) / 100 - 0.5) * 0.4;
        const jitterY = (((seed * 31 + 7) % 100) / 100 - 0.5) * 0.4;
        return { ...e, x: e.heartRating + jitterX, y: e.headRating + jitterY };
    });

    const scale = (val: number) => padding + (val / 5) * (size - 2 * padding);
    const invertScale = (val: number) => size - (padding + (val / 5) * (size - 2 * padding));

    const getColor = (t: string) => {
        if (t === "movie") return "var(--color-primary)";
        if (t === "book") return "var(--color-lavender)";
        if (t === "tvshow") return "var(--color-secondary)";
        if (t === "videogame") return "var(--color-accent)";
        return "var(--color-peach)";
    };

    return (
        <div className="w-full max-w-[380px] mx-auto rounded-xl p-4 aspect-square relative" style={{ background: "var(--desk)", border: "1px solid var(--app-border)" }}>
            <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full overflow-visible">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                    <g key={i}>
                        <line x1={scale(0)} y1={invertScale(i)} x2={scale(5)} y2={invertScale(i)} stroke="var(--app-rule)" strokeWidth="1" />
                        <line x1={scale(i)} y1={invertScale(0)} x2={scale(i)} y2={invertScale(5)} stroke="var(--app-rule)" strokeWidth="1" />
                        <text x={scale(0) - 10} y={invertScale(i)} dy="4" textAnchor="end" fontSize="10" fill="var(--app-muted)">{i}</text>
                        <text x={scale(i)} y={invertScale(0) + 15} textAnchor="middle" fontSize="10" fill="var(--app-muted)">{i}</text>
                    </g>
                ))}
                <text x={10} y={size / 2} transform={`rotate(-90 10,${size / 2})`} textAnchor="middle" fontSize="11" fill="var(--app-muted)" fontWeight="bold">HEAD</text>
                <text x={size / 2} y={size - 5} textAnchor="middle" fontSize="11" fill="var(--app-muted)" fontWeight="bold">HEART</text>
                <line x1={scale(0)} y1={invertScale(0)} x2={scale(5)} y2={invertScale(5)} stroke="var(--app-border)" strokeDasharray="4" strokeWidth="1.5" />
                {points.map((p) => (
                    <circle key={p._id} cx={scale(p.x)} cy={invertScale(p.y)} r={4} fill={getColor(p.type)} opacity={0.85}>
                        <title>{p.title} ({p.type}): Head {p.headRating}, Heart {p.heartRating}</title>
                    </circle>
                ))}
            </svg>
        </div>
    );
}

function TrendLine({ entries, field, color, isPercentage5 }: { entries: HeadHeartEntry[]; field: "headRating" | "heartRating"; color: string; isPercentage5?: boolean }) {
    if (entries.length < 2) return <div className="h-32 flex items-center justify-center opacity-40">Need more data</div>;

    const sorted = [...entries].sort((a, b) => a.dateWatched - b.dateWatched);
    const windowSize = Math.max(2, Math.floor(sorted.length / 5));
    const dataPoints = [];

    for (let i = 0; i <= sorted.length - windowSize; i++) {
        const slice = sorted.slice(i, i + windowSize);
        const value = isPercentage5
            ? (slice.filter((e) => e[field] === 5).length / windowSize) * 100
            : slice.reduce((acc, e) => acc + e[field], 0) / windowSize;
        dataPoints.push({ x: i, y: value });
    }

    const width = 300;
    const height = 100;
    const maxY = isPercentage5 ? 100 : 5;
    const getX = (i: number) => (i / (dataPoints.length - 1 || 1)) * width;
    const getY = (val: number) => height - (val / maxY) * height;
    const pathD = `M ${dataPoints.map((p, i) => `${getX(i)},${getY(p.y)}`).join(" L ")}`;

    return (
        <div className="w-full overflow-hidden">
            <svg viewBox={`0 0 ${width} ${height + 20}`} className="w-full h-auto">
                <line x1="0" y1={height} x2={width} y2={height} stroke="var(--app-rule)" strokeWidth="1" />
                <line x1="0" y1={0} x2={width} y2={0} stroke="var(--app-rule)" strokeWidth="1" strokeDasharray="4" />
                <path d={pathD} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                <text x="0" y={height + 15} fontSize="10" fill="var(--app-muted)">Oldest</text>
                <text x={width} y={height + 15} textAnchor="end" fontSize="10" fill="var(--app-muted)">Newest</text>
            </svg>
        </div>
    );
}

function useWorldComparison(entries: MediaEntry[]) {
    const getGlobalRating = useAction(api.lookup.getGlobalRating);
    const [comparisons, setComparisons] = useState<number[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        const candidates = [...entries]
            .filter((entry) => (entry.type === "movie" || entry.type === "tvshow" || entry.type === "book") && getNormalizedScore(entry) !== null)
            .sort((a, b) => b.dateWatched - a.dateWatched)
            .slice(0, 12);
        let cancelled = false;
        if (candidates.length === 0) {
            void Promise.resolve().then(() => {
                if (!cancelled) {
                    setComparisons([]);
                    setLoading(false);
                }
            });
            return () => { cancelled = true; };
        }

        void Promise.resolve().then(() => {
            if (!cancelled) setLoading(true);
        });
        void Promise.all(
            candidates.map(async (entry) => {
                try {
                    const score = getNormalizedScore(entry);
                    if (score === null) return null;
                    const result = await getGlobalRating({ title: entry.title, type: entry.type });
                    if (result.globalRating === null) return null;
                    return score - result.globalRating;
                } catch {
                    return null;
                }
            })
        ).then((results) => {
            if (!cancelled) {
                setComparisons(results.filter((r): r is number => r !== null));
                setLoading(false);
            }
        });
        return () => { cancelled = true; };
    }, [entries, getGlobalRating]);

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

    return { loading, compared: comparisons.length, averageDifference, bigDisagreements, label, description };
}

function useStats(entries: MediaEntry[]) {
    return useMemo(() => {
        const hhEntries = entries.filter(isHeadHeartEntry);
        const ratedEntries = entries
            .map((entry) => ({ entry, score: getNormalizedScore(entry) }))
            .filter((x): x is { entry: MediaEntry; score: number } => x.score !== null);

        if (entries.length === 0) {
            return {
                hhEntries,
                ratedCount: 0,
                hotZone: "N/A",
                voidZone: "All",
                perType: [] as { type: string; count: number; hhCount: number; avgHead: number; avgHeart: number; best: string | null }[],
                total: 0,
                averageHead: 0,
                averageHeart: 0,
                averageRating: 0,
                headDistribution: [0, 0, 0, 0, 0, 0],
                heartDistribution: [0, 0, 0, 0, 0, 0],
                topTypeLabel: "—",
                topTypeCount: 0,
                currentStreak: 0,
                personality: { title: "Balanced", icon: "❀" },
                headHeartInsight: "Log a rating to begin.",
                favorites: [] as { entry: MediaEntry; score: number }[],
                monthlyActivity: [] as { key: string; label: string; count: number }[],
                maxMonthlyCount: 1,
                prolificMonth: { label: "—", count: 0 },
                journey: {
                    hasAny: false,
                    avgFinishMs: null as number | null,
                    finishCount: 0,
                    avgWishlistMs: null as number | null,
                    wishlistCount: 0,
                    fastestFinish: null as { title: string; ms: number } | null,
                    longestInProgress: null as { title: string; ms: number } | null,
                    longestWishlist: null as { title: string; ms: number } | null,
                    byType: [] as { type: string; avgMs: number; count: number }[],
                },
            };
        }

        // Head & Heart analytics
        const counts: Record<string, number> = {};
        hhEntries.forEach((e) => {
            const key = `${Math.floor(e.headRating)}-${Math.floor(e.heartRating)}`;
            counts[key] = (counts[key] || 0) + 1;
        });
        let maxCell = "";
        let maxCount = 0;
        Object.entries(counts).forEach(([k, v]) => {
            if (v > maxCount) { maxCount = v; maxCell = k; }
        });
        const hotZone = maxCell ? `Head ${maxCell.split("-")[0]} / Heart ${maxCell.split("-")[1]}` : "N/A";

        const corners = { tl: 0, tr: 0, bl: 0, br: 0 };
        hhEntries.forEach((e) => {
            if (e.headRating >= 3 && e.heartRating <= 2) corners.tl++;
            if (e.headRating >= 3 && e.heartRating >= 3) corners.tr++;
            if (e.headRating <= 2 && e.heartRating <= 2) corners.bl++;
            if (e.headRating <= 2 && e.heartRating >= 3) corners.br++;
        });
        const voidZone =
            Object.entries(corners)
                .filter(([, count]) => count === 0)
                .map(([k]) => (k === "tl" ? "Academic" : k === "tr" ? "Masterpiece" : k === "bl" ? "Trash" : "Guilty Pleasure"))
                .join(", ") || "None";

        const types = Array.from(new Set(entries.map((e) => e.type)));
        const perType = types.map((t) => {
            const subset = entries.filter((e) => e.type === t);
            const subsetHH = subset.filter(isHeadHeartEntry);
            const avgHead = subsetHH.length ? subsetHH.reduce((s, e) => s + e.headRating, 0) / subsetHH.length : 0;
            const avgHeart = subsetHH.length ? subsetHH.reduce((s, e) => s + e.heartRating, 0) / subsetHH.length : 0;
            const subsetRated = subset
                .map((e) => ({ e, s: getNormalizedScore(e) }))
                .filter((x): x is { e: MediaEntry; s: number } => x.s !== null);
            const best = subsetRated.length
                ? subsetRated.reduce((a, b) => (a.s >= b.s ? a : b)).e.title
                : null;
            return { type: t, count: subset.length, hhCount: subsetHH.length, avgHead, avgHeart, best };
        });

        const averageHead = hhEntries.length ? hhEntries.reduce((s, e) => s + e.headRating, 0) / hhEntries.length : 0;
        const averageHeart = hhEntries.length ? hhEntries.reduce((s, e) => s + e.heartRating, 0) / hhEntries.length : 0;
        const averageRating = ratedEntries.length
            ? ratedEntries.reduce((s, x) => s + x.score, 0) / ratedEntries.length
            : 0;

        const headDistribution = Array.from({ length: 6 }, (_, i) => hhEntries.filter((e) => Math.round(e.headRating) === i).length);
        const heartDistribution = Array.from({ length: 6 }, (_, i) => hhEntries.filter((e) => Math.round(e.heartRating) === i).length);
        const topType = [...perType].sort((a, b) => b.count - a.count)[0];

        const monthlyCounts = new Map<string, { label: string; count: number }>();
        entries.forEach((entry) => {
            const date = new Date(entry.dateWatched);
            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
            const current = monthlyCounts.get(key);
            monthlyCounts.set(key, {
                label: date.toLocaleDateString(undefined, { month: "short", year: "numeric" }),
                count: (current?.count ?? 0) + 1,
            });
        });
        const monthlyActivity = [...monthlyCounts.entries()]
            .map(([key, value]) => ({ key, ...value }))
            .sort((a, b) => a.key.localeCompare(b.key));
        const prolificMonth = [...monthlyActivity].sort((a, b) => b.count - a.count)[0] ?? { label: "—", count: 0 };

        const favorites = [...ratedEntries].sort((a, b) => b.score - a.score).slice(0, 5);

        const weekKey = (date: Date) => {
            const monday = new Date(date);
            monday.setHours(0, 0, 0, 0);
            monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
            return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
        };
        const loggedWeeks = new Set(entries.map((entry) => weekKey(new Date(entry.dateWatched))));
        let currentStreak = 0;
        const week = new Date();
        while (loggedWeeks.has(weekKey(week))) {
            currentStreak++;
            week.setDate(week.getDate() - 7);
        }

        const difference = averageHeart - averageHead;
        const personality =
            difference > 0.35
                ? { title: "Heart-leaning", icon: "♡" }
                : difference < -0.35
                ? { title: "Head-leaning", icon: "✦" }
                : { title: "Balanced", icon: "❀" };
        const headHeartInsight =
            difference === 0
                ? "Head and Heart averages match."
                : `${Math.abs(difference).toFixed(1)} point${Math.abs(difference) >= 1 ? "s" : ""} toward ${difference > 0 ? "Heart" : "Head"}.`;

        // Journey & pace metrics from preserved lifecycle timestamps
        const finishDurations = entries
            .filter((e): e is MediaEntry & { startedAt: number } => e.startedAt != null && e.dateWatched >= e.startedAt)
            .map((e) => ({ title: e.title, type: e.type, ms: e.dateWatched - e.startedAt }));

        const wishlistToFinish = entries
            .filter((e): e is MediaEntry & { wishlistedAt: number } => e.wishlistedAt != null && e.dateWatched >= e.wishlistedAt)
            .map((e) => ({ title: e.title, type: e.type, ms: e.dateWatched - e.wishlistedAt }));

        const wishlistWait = entries
            .filter((e): e is MediaEntry & { wishlistedAt: number } => e.wishlistedAt != null && (e.startedAt ?? e.dateWatched) >= e.wishlistedAt)
            .map((e) => ({ title: e.title, ms: (e.startedAt ?? e.dateWatched) - e.wishlistedAt }));

        const avgFinishMs = finishDurations.length
            ? finishDurations.reduce((sum, x) => sum + x.ms, 0) / finishDurations.length
            : null;
        const avgWishlistMs = wishlistWait.length
            ? wishlistWait.reduce((sum, x) => sum + x.ms, 0) / wishlistWait.length
            : null;
        const fastestFinish = finishDurations.length
            ? finishDurations.reduce((a, b) => (a.ms <= b.ms ? a : b))
            : null;
        const longestInProgress = finishDurations.length
            ? finishDurations.reduce((a, b) => (a.ms >= b.ms ? a : b))
            : null;
        const longestWishlist = wishlistToFinish.length
            ? wishlistToFinish.reduce((a, b) => (a.ms >= b.ms ? a : b))
            : null;

        const finishByTypeMap = new Map<string, { sum: number; count: number }>();
        finishDurations.forEach((d) => {
            const cur = finishByTypeMap.get(d.type) ?? { sum: 0, count: 0 };
            finishByTypeMap.set(d.type, { sum: cur.sum + d.ms, count: cur.count + 1 });
        });
        const journeyByType = [...finishByTypeMap.entries()]
            .map(([t, v]) => ({ type: t, avgMs: v.sum / v.count, count: v.count }))
            .sort((a, b) => b.count - a.count);

        const journey = {
            hasAny: finishDurations.length > 0 || wishlistToFinish.length > 0,
            avgFinishMs,
            finishCount: finishDurations.length,
            avgWishlistMs,
            wishlistCount: wishlistWait.length,
            fastestFinish,
            longestInProgress,
            longestWishlist,
            byType: journeyByType,
        };

        return {
            hhEntries,
            ratedCount: ratedEntries.length,
            hotZone,
            voidZone,
            perType,
            total: entries.length,
            averageHead,
            averageHeart,
            averageRating,
            headDistribution,
            heartDistribution,
            topTypeLabel: topType ? friendlyType(topType.type) : "—",
            topTypeCount: topType?.count ?? 0,
            currentStreak,
            personality,
            headHeartInsight,
            favorites,
            monthlyActivity,
            maxMonthlyCount: Math.max(...monthlyActivity.map((m) => m.count), 1),
            prolificMonth,
            journey,
        };
    }, [entries]);
}
