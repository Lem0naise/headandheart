import { useState } from "react";
import { buildJournalCsv, type MediaType, type UnifiedMedia, type WorkspaceData } from "./types";
import { useModalDialog } from "./modalA11y";

type ExportSource = "all" | "library" | "wishlist" | "currently" | "dnf";

const TYPE_LABELS: Record<string, string> = {
  movie: "Movies",
  book: "Books",
  tvshow: "TV Shows",
  videogame: "Video Games",
  boardgame: "Board Games",
};

export default function ExportModal({
  onClose,
  workspace,
}: {
  onClose: () => void;
  workspace?: WorkspaceData | null;
}) {
  const [source, setSource] = useState<ExportSource>("all");
  const [mediaFilter, setMediaFilter] = useState<MediaType | "all">("all");
  const allMedia: UnifiedMedia[] | undefined = workspace
    ? [
        ...workspace.library.map((item) => ({
          ...item,
          status: "library" as const,
          activityDate: item.dateWatched,
        })),
        ...workspace.currently.map((item) => ({
          ...item,
          status: "currently" as const,
          activityDate: item.dateStarted,
        })),
        ...workspace.wishlist.map((item) => ({
          ...item,
          status: "wishlist" as const,
          activityDate: item.dateAdded,
        })),
        ...(workspace.dnf ?? []).map((item) => ({
          ...item,
          status: "dnf" as const,
          activityDate: item.dateDropped,
        })),
      ]
    : undefined;

  const dialogRef = useModalDialog(onClose);

  const filtered = (allMedia ?? []).filter(
    (item) =>
      (source === "all" || item.status === source) &&
      (mediaFilter === "all" || item.type === mediaFilter)
  );

  const handleExport = () => {
    const csv = buildJournalCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `headandheart-${source}-export-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" ref={dialogRef} role="dialog" aria-modal="true" aria-label="Export CSV" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Export CSV</h2>
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <label className="text-xs opacity-70 block mb-1">Status</label>
            <select
              className="select w-full"
              value={source}
              onChange={(e) => setSource(e.target.value as ExportSource)}
            >
              <option value="all">All statuses</option>
              <option value="library">Done</option>
              <option value="currently">In Progress</option>
              <option value="wishlist">Wishlist</option>
              <option value="dnf">Did Not Finish</option>
            </select>
          </div>

          <div>
            <label className="text-xs opacity-70 block mb-1">Media type</label>
            <select
              className="select w-full"
              value={mediaFilter}
              onChange={(e) => setMediaFilter(e.target.value as MediaType | "all")}
            >
              <option value="all">All types</option>
              {Object.entries(TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="margin-note rounded p-3 text-center" style={{ background: "var(--tape)" }}>
            {allMedia === undefined
              ? "Loading your journal…"
              : `${filtered.length} item${filtered.length !== 1 ? "s" : ""} ready to export`}
          </div>

          <div className="flex gap-2 justify-end pt-1">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleExport}
              disabled={allMedia === undefined || filtered.length === 0}
            >
              Export CSV
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
