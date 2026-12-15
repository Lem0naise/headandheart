import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { MediaType } from "./types";

type ReviewCandidate = {
  title: string;
  providerId?: string;
  year?: string;
  creator?: string;
  poster?: string;
};

type ReviewDecision = {
  key: string;
  type: MediaType;
  title: string;
  itemCount: number;
  status: "ready" | "needs_review";
  reason?: string;
  stored?: {
    titles: string[];
    creators: string[];
    posters: string[];
    statuses: string[];
  };
  candidates?: ReviewCandidate[];
};

const TYPE_LABELS: Record<MediaType, string> = {
  movie: "Movie",
  tvshow: "TV",
  book: "Book",
  videogame: "Video game",
  boardgame: "Board game",
};

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ManualReviewPage() {
  const access = useQuery(api.catalogReview.access, {});
  const scan = useAction(api.catalogReview.scan);
  const applyLink = useAction(api.catalogReview.apply);
  const [decisions, setDecisions] = useState<ReviewDecision[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scannedCount, setScannedCount] = useState(0);
  const [doneScanning, setDoneScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkingKey, setLinkingKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaType>("all");
  const cancelledRef = useRef(false);
  const startedRef = useRef(false);

  const scanQueue = useCallback(async () => {
    setScanning(true);
    setDoneScanning(false);
    setError(null);
    let afterKey: string | undefined;
    let count = 0;
    try {
      while (!cancelledRef.current) {
        const res = await scan({
          limit: 20,
          ...(afterKey ? { afterKey } : {}),
        });
        if (cancelledRef.current) return;
        const batch = (res.decisions ?? []) as ReviewDecision[];
        if (batch.length === 0) break;
        setDecisions((prev) => {
          const seen = new Set(prev.map((item) => item.key));
          return [...prev, ...batch.filter((item) => !seen.has(item.key))];
        });
        count += batch.length;
        setScannedCount(count);
        afterKey = batch[batch.length - 1]?.key;
      }
      if (!cancelledRef.current) setDoneScanning(true);
    } catch (err) {
      if (!cancelledRef.current) setError(errorText(err, "Could not scan the review queue."));
    } finally {
      if (!cancelledRef.current) setScanning(false);
    }
  }, [scan]);

  useEffect(() => {
    if (access?.allowed && !startedRef.current) {
      startedRef.current = true;
      cancelledRef.current = false;
      void scanQueue();
    }
    return () => {
      cancelledRef.current = true;
    };
  }, [access?.allowed, scanQueue]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return decisions.filter((item) => {
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (!needle) return true;
      const haystack = [
        item.title,
        ...(item.stored?.titles ?? []),
        ...(item.stored?.creators ?? []),
        ...(item.candidates ?? []).flatMap((c) => [c.title, c.creator ?? "", c.year ?? ""]),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [decisions, query, typeFilter]);

  const linkCandidate = async (decision: ReviewDecision, candidate: ReviewCandidate) => {
    if (!candidate.providerId || linkingKey) return;
    setLinkingKey(decision.key);
    setError(null);
    setNotice(null);
    try {
      const result = await applyLink({
        key: decision.key,
        type: decision.type,
        providerId: candidate.providerId,
      });
      if (result?.linked) {
        setDecisions((prev) => prev.filter((item) => item.key !== decision.key));
        setNotice(
          `Linked ${decision.title} to ${candidate.title} (${result.linked} journal item${result.linked === 1 ? "" : "s"}).`
        );
      } else {
        setError(`Could not link ${decision.title}: ${result?.skipped ?? "no matching journal items"}.`);
      }
    } catch (err) {
      setError(errorText(err, `Could not link ${decision.title}.`));
    } finally {
      setLinkingKey(null);
    }
  };

  if (access === undefined) {
    return (
      <div className="collection-content manual-review-page">
        <p role="status">Checking access…</p>
      </div>
    );
  }

  if (!access.allowed) {
    return (
      <section className="collection-content manual-review-page page-sheet empty-state">
        <h1 className="text-3xl">Manual review</h1>
        {access.reason === "unconfigured" ? (
          <p className="margin-note mt-3">
            This developer page is locked. Set <code>MANUAL_REVIEW_EMAILS</code> in the Convex
            environment to a comma-separated list of allowed account emails.
          </p>
        ) : access.reason === "signed-out" ? (
          <p className="margin-note mt-3">Sign in with an authorized developer account to review legacy title links.</p>
        ) : (
          <p className="margin-note mt-3">This page is restricted to authorized developer accounts.</p>
        )}
      </section>
    );
  }

  return (
    <div className="collection-content manual-review-page">
      <section className="page-sheet">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl">Manual title-link review</h1>
            <p className="margin-note mt-1">
              Unlinked legacy journal groups. Pick the correct provider title to create the
              shared title page and link the matching journal items.
            </p>
          </div>
          <div className="text-right text-xs opacity-70">
            <div>{decisions.length} groups loaded</div>
            {scanning ? (
              <div role="status">Scanning… {scannedCount} checked</div>
            ) : doneScanning ? (
              <div>{decisions.length === 0 ? "Queue empty" : "Scan complete"}</div>
            ) : null}
          </div>
        </div>
        {scanning && (
          <div className="manual-review-progress mt-3" role="status">
            <div className="import-progress-bar">
              <div className="progress-fill manual-review-progress-fill" />
            </div>
            <p className="margin-note mt-1">Searching providers for the remaining unlinked titles…</p>
          </div>
        )}
        {error && <p role="alert" className="error-banner mt-3">{error}</p>}
        {notice && <p role="status" className="import-summary-card mt-3 text-sm">{notice}</p>}
        <div className="manual-review-controls mt-4">
          <input
            type="search"
            className="input"
            placeholder="Filter by stored or candidate title/creator…"
            aria-label="Filter review groups"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            className="select"
            aria-label="Filter review groups by media type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as "all" | MediaType)}
          >
            <option value="all">All media</option>
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void scanQueue()} disabled={scanning}>
            {scanning ? "Scanning…" : "Rescan"}
          </button>
        </div>
      </section>

      {visible.length === 0 ? (
        <section className="page-sheet empty-state mt-4">
          <p className="margin-note">
            {decisions.length === 0 && !scanning
              ? "No unlinked legacy groups found. All caught up."
              : "No groups match this filter."}
          </p>
        </section>
      ) : (
        <div className="manual-review-list mt-4">
          {visible.map((decision) => {
            const typeLabel = TYPE_LABELS[decision.type];
            return (
              <article key={decision.key} className="page-sheet manual-review-card">
                <div className="manual-review-stored">
                  <div className="manual-review-stored-head">
                    <div>
                      <h2 className="text-2xl">{decision.title}</h2>
                      <p className="margin-note">
                        {typeLabel} · {decision.itemCount} stored item{decision.itemCount === 1 ? "" : "s"} · {decision.reason ?? decision.status}
                      </p>
                    </div>
                    {decision.stored?.posters.length ? (
                      <div className="manual-review-stored-posters">
                        {decision.stored.posters.map((poster) => (
                          <img key={poster} src={poster} alt="" className="manual-review-poster" />
                        ))}
                      </div>
                    ) : null}
                  </div>
                  {decision.stored && (decision.stored.creators.length > 0 || decision.stored.statuses.length > 0) && (
                    <p className="margin-note mt-1">
                      {decision.stored.statuses.length > 0 && `Status: ${decision.stored.statuses.join(", ")}`}
                      {decision.stored.creators.length > 0 && ` · Creator: ${decision.stored.creators.join("; ")}`}
                    </p>
                  )}
                </div>
                <div className="manual-review-candidates">
                  {(decision.candidates ?? []).length === 0 ? (
                    <p className="margin-note">No provider candidates were returned. Search manually or refine the stored title later.</p>
                  ) : (
                    (decision.candidates ?? []).map((candidate) => (
                      <div key={`${candidate.providerId ?? candidate.title}`} className="manual-review-candidate">
                        {candidate.poster ? (
                          <img src={candidate.poster} alt="" className="manual-review-poster" loading="lazy" />
                        ) : (
                          <div className="manual-review-poster manual-review-poster-placeholder" aria-hidden="true">—</div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{candidate.title}</p>
                          <p className="margin-note">
                            {[candidate.year, candidate.creator, candidate.providerId && `ID ${candidate.providerId}`]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!candidate.providerId || linkingKey === decision.key}
                          onClick={() => void linkCandidate(decision, candidate)}
                        >
                          {linkingKey === decision.key ? "Linking…" : "Link title page"}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
