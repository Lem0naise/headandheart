import { useRef, useMemo, useState, type ReactNode, type FormEvent } from "react";
import { HeadHeartDial } from "./HeadHeartDial";
import { useMutation, useQuery } from "convex/react";
import { navigateClientPath } from "./urlState";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { hydrateListsFromWorkspace } from "./listHydration";
import {
  getNormalizedScore,
  type AppMode,
  type HydratedList,
  type HydratedListItem,
  type ListVisibility,
  type MediaType,
  type WorkspaceData,
} from "./types";

export interface ListsPageProps {
  onBack: () => void;
  onToast: (msg: string) => void;
  onInspectItem?: (itemStatus: AppMode, itemId: string) => void;
  workspace?: WorkspaceData | null;
  initialListId?: string;
}

const MEDIA_TYPE_ORDER: MediaType[] = [
  "movie",
  "tvshow",
  "book",
  "videogame",
  "boardgame",
];

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ConvexError && typeof err.data === "string") return err.data;
  return fallback;
}

function mediaShortLabel(type: MediaType): string {
  switch (type) {
    case "movie":
      return "Movie";
    case "tvshow":
      return "TV";
    case "book":
      return "Book";
    case "videogame":
      return "Game";
    case "boardgame":
      return "Board";
  }
}

function mediaCountLabel(type: MediaType, count: number): string {
  switch (type) {
    case "movie":
      return count === 1 ? "1 movie" : `${count} movies`;
    case "tvshow":
      return `${count} TV`;
    case "book":
      return count === 1 ? "1 book" : `${count} books`;
    case "videogame":
      return count === 1 ? "1 game" : `${count} games`;
    case "boardgame":
      return count === 1 ? "1 board" : `${count} board`;
  }
}

function mediaFallbackEmoji(type: MediaType): string {
  switch (type) {
    case "movie":
      return "🎬";
    case "tvshow":
      return "📺";
    case "book":
      return "📖";
    case "videogame":
      return "🎮";
    case "boardgame":
      return "🎲";
  }
}

function statusLabel(status: AppMode): string {
  switch (status) {
    case "library":
      return "Done";
    case "currently":
      return "In Progress";
    case "wishlist":
      return "Wishlist";
    case "dnf":
      return "DNF";
  }
}

function formatListItemRating(
  item: HydratedListItem
): { label: ReactNode; title: string } | null {
  const score = getNormalizedScore({
    _id: item.itemId as Id<"mediaEntries">,
    title: item.title,
    type: item.type,
    dateWatched: item.activityDate,
    headRating: item.headRating,
    heartRating: item.heartRating,
    rating: item.rating,
    ratingSystem: item.ratingSystem,
  });
  if (score === null) return null;

  const sys =
    item.ratingSystem ??
    (item.headRating != null && item.heartRating != null ? "head_heart" : undefined);

  if (sys === "thumbs" && item.rating != null) {
    return {
      label: item.rating === 1 ? "👍" : "👎",
      title: item.rating === 1 ? "Liked" : "Disliked",
    };
  }
  if (sys === "head_heart" && item.headRating != null && item.heartRating != null) {
    return {
      label: <HeadHeartDial head={item.headRating} heart={item.heartRating} size={40} />,
      title: `Head ${item.headRating}/5 · Heart ${item.heartRating}/5`,
    };
  }
  return {
    label: `★ ${score.toFixed(1)}`,
    title: `${score.toFixed(1)}/5`,
  };
}

function getMediaMix(items: HydratedListItem[]): { type: MediaType; count: number }[] {
  const counts: Record<MediaType, number> = {
    movie: 0,
    tvshow: 0,
    book: 0,
    videogame: 0,
    boardgame: 0,
  };
  for (const item of items) {
    counts[item.type]++;
  }
  return MEDIA_TYPE_ORDER.filter((t) => counts[t] > 0).map((type) => ({
    type,
    count: counts[type],
  }));
}

function ListCollage({ items }: { items: HydratedListItem[] }) {
  const slots = [0, 1, 2, 3];
  return (
    <div className="grid grid-cols-4 gap-1.5 w-full" aria-hidden="true">
      {slots.map((idx) => {
        const item = items[idx];
        if (!item) {
          return (
            <div
              key={idx}
              className="rounded-md flex items-center justify-center"
              style={{
                aspectRatio: "2 / 3",
                background: "color-mix(in srgb, var(--desk) 55%, var(--paper-surface))",
                border: "1px dashed var(--app-border)",
              }}
            >
              <span className="text-xs opacity-20">·</span>
            </div>
          );
        }
        if (item.posterUrl) {
          return (
            <div
              key={item.listItemId}
              className="rounded-md overflow-hidden"
              style={{
                aspectRatio: "2 / 3",
                border: "1px solid var(--app-border)",
                background: "var(--paper-surface)",
              }}
            >
              <img
                src={item.posterUrl}
                alt=""
                className="w-full h-full object-cover block"
                loading="lazy"
              />
            </div>
          );
        }
        return (
          <div
            key={item.listItemId}
            className={`type-${item.type} rounded-md flex flex-col items-center justify-center p-1 text-center overflow-hidden`}
            style={{
              aspectRatio: "2 / 3",
              border: "1px solid var(--app-border)",
              background:
                "linear-gradient(145deg, color-mix(in srgb, var(--type-accent, var(--color-primary)) 22%, var(--paper-raised)), var(--desk))",
            }}
          >
            <span className="text-lg leading-none">{mediaFallbackEmoji(item.type)}</span>
            <span
              className="mt-1 text-[0.65rem] leading-tight opacity-80 w-full truncate"
              style={{ color: "var(--app-text)" }}
            >
              {item.title}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function RankedBadge() {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-xs shrink-0"
      style={{
        background: "color-mix(in srgb, var(--color-primary) 18%, var(--paper-surface))",
        border: "1px solid color-mix(in srgb, var(--color-primary) 45%, var(--app-border))",
        color: "var(--color-primary)",
      }}
    >
      # Ranked
    </span>
  );
}

function StatusTag({ status }: { status: AppMode }) {
  return <span className={`status-tag status-tag-${status}`}>{statusLabel(status)}</span>;
}

const LIST_VISIBILITY_LABELS = {
  private: "Private",
  friends: "Friends",
  public: "Public",
};

function VisibilityBadge({ visibility = "private" }: { visibility?: ListVisibility }) {
  return (
    <span className={`list-visibility-badge list-visibility-badge-${visibility}`}>
      {LIST_VISIBILITY_LABELS[visibility]}
    </span>
  );
}

function VisibilityField({
  value,
  onChange,
}: {
  value: ListVisibility;
  onChange: (value: ListVisibility) => void;
}) {
  return (
    <div>
      <label htmlFor="list-visibility" className="block text-sm mb-1">Visibility</label>
      <select
        id="list-visibility"
        aria-describedby="list-visibility-note"
        className="select w-full"
        value={value}
        onChange={(e) => onChange(e.target.value as ListVisibility)}
      >
        {Object.entries(LIST_VISIBILITY_LABELS).map(([key, label]) => (
          <option key={key} value={key}>{label}</option>
        ))}
      </select>
      <p id="list-visibility-note" className="list-visibility-note">
        {value === "private"
          ? "Only you can see this list."
          : value === "friends"
            ? "Your friends can see this list via its link, even if your journal is private."
            : "Anyone with the link can see this list, even without an account."}
        {value !== "private" && " The list includes its description and titles. Notes and ratings stay private here."}
      </p>
    </div>
  );
}

function shareLinkUrl(listId: string): string {
  return `${window.location.origin}/lists/${listId}`;
}

export default function ListsPage({
  onBack,
  onToast,
  onInspectItem,
  workspace,
  initialListId,
}: ListsPageProps) {
  const hasWorkspace = Boolean(workspace);
  // Reuse the live workspace for item fields whenever it is loaded; only fall
  // back to full server hydration when the workspace is unavailable.
  const liveLists = useQuery(api.lists.getLists, hasWorkspace ? "skip" : {});
  const liveStructure = useQuery(api.lists.getListsStructure, hasWorkspace ? {} : "skip");
  const createList = useMutation(api.lists.createList);
  const updateList = useMutation(api.lists.updateList);
  const deleteList = useMutation(api.lists.deleteList);
  const removeItemFromList = useMutation(api.lists.removeItemFromList);
  const reorderListItems = useMutation(api.lists.reorderListItems);
  const updateListItemNote = useMutation(api.lists.updateListItemNote);
  const addItemToList = useMutation(api.lists.addItemToList);

  const lists: HydratedList[] = useMemo(() => {
    if (hasWorkspace) {
      return liveStructure ? hydrateListsFromWorkspace(liveStructure, workspace) : [];
    }
    return (liveLists ?? []) as HydratedList[];
  }, [hasWorkspace, liveStructure, liveLists, workspace]);
  const listsLoading = hasWorkspace ? liveStructure === undefined : liveLists === undefined;

  const [selectedListId, setSelectedListId] = useState<Id<"lists"> | null>(
    () => (initialListId ? (initialListId as Id<"lists">) : null)
  );
  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const [selectedAddKeys, setSelectedAddKeys] = useState<Set<string>>(new Set());
  const [addingItems, setAddingItems] = useState(false);
  const [undoRemoved, setUndoRemoved] = useState<{
    listId: Id<"lists">;
    item: HydratedListItem;
    index: number;
  } | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Create form state
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newIsRanked, setNewIsRanked] = useState(false);
  const [newVisibility, setNewVisibility] = useState<ListVisibility>("private");
  const [newShowUsername, setNewShowUsername] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [savingCreate, setSavingCreate] = useState(false);

  // Edit list state
  const [editingList, setEditingList] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editIsRanked, setEditIsRanked] = useState(false);
  const [editVisibility, setEditVisibility] = useState<ListVisibility>("private");
  const [editShowUsername, setEditShowUsername] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletingList, setDeletingList] = useState(false);

  // Item actions & inline note editing
  const [editingNoteId, setEditingNoteId] = useState<Id<"listItems"> | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    id: string;
    state: "copying" | "copied" | "error";
  } | null>(null);

  const selectedList = useMemo(
    () => (selectedListId ? lists.find((l) => l._id === selectedListId) ?? null : null),
    [lists, selectedListId]
  );

  const openList = (list: HydratedList) => {
    setSelectedListId(list._id);
    setEditingList(false);
    setConfirmingDelete(false);
    setEditError(null);
    setEditingNoteId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeList = () => {
    setAddPickerOpen(false);
    setUndoRemoved(null);
    if (initialListId) {
      onBack();
      return;
    }
    setSelectedListId(null);
    setEditingList(false);
    setConfirmingDelete(false);
    setEditError(null);
    setEditingNoteId(null);
  };

  const openCreateForm = () => {
    setNewName("");
    setNewDescription("");
    setNewIsRanked(false);
    setNewVisibility("private");
    setNewShowUsername(true);
    setCreateError(null);
    setCreating(true);
  };

  const handleCreateList = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreateError("List name is required.");
      return;
    }
    setSavingCreate(true);
    setCreateError(null);
    try {
      await createList({
        name: trimmed,
        description: newDescription.trim() || undefined,
        isRanked: newIsRanked,
        visibility: newVisibility,
        showUsername: newShowUsername,
      });
      setCreating(false);
      setNewName("");
      setNewDescription("");
      setNewIsRanked(false);
      setNewVisibility("private");
      setNewShowUsername(true);
      onToast(`Created "${trimmed}".`);
    } catch (err) {
      console.error("Failed to create list:", err);
      setCreateError(errorMessage(err, "Could not create list. Please try again."));
    } finally {
      setSavingCreate(false);
    }
  };

  const toggleEditList = (list: HydratedList) => {
    if (editingList) {
      setEditingList(false);
      setConfirmingDelete(false);
      setEditError(null);
      return;
    }
    setEditName(list.name);
    setEditDescription(list.description ?? "");
    setEditIsRanked(list.isRanked);
    setEditVisibility(list.visibility ?? "private");
    setEditShowUsername(list.showUsername ?? true);
    setEditError(null);
    setConfirmingDelete(false);
    setEditingList(true);
  };

  const handleUpdateList = async (e: FormEvent, listId: Id<"lists">) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditError("List name is required.");
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateList({
        id: listId,
        name: trimmed,
        description: editDescription.trim(),
        isRanked: editIsRanked,
        visibility: editVisibility,
        showUsername: editShowUsername,
      });
      setEditingList(false);
      setConfirmingDelete(false);
      onToast("List updated.");
    } catch (err) {
      console.error("Failed to update list:", err);
      setEditError(errorMessage(err, "Could not update list."));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteList = async (list: HydratedList) => {
    setDeletingList(true);
    setEditError(null);
    try {
      await deleteList({ id: list._id });
      closeList();
      onToast(`Deleted "${list.name}".`);
    } catch (err) {
      console.error("Failed to delete list:", err);
      setEditError(errorMessage(err, "Could not delete list."));
    } finally {
      setDeletingList(false);
    }
  };

  const copyShareLink = async (list: HydratedList) => {
    const url = shareLinkUrl(list._id);
    setCopyFeedback({ id: list._id, state: "copying" });
    try {
      await navigator.clipboard.writeText(url);
      setCopyFeedback({ id: list._id, state: "copied" });
      onToast("Share link copied to clipboard.");
      window.setTimeout(() => {
        setCopyFeedback((cur) => (cur?.id === list._id ? null : cur));
      }, 2000);
    } catch (err) {
      console.error("Failed to copy share link:", err);
      setCopyFeedback({ id: list._id, state: "error" });
      onToast("Select the link to copy it manually.");
    }
  };

  const handleMoveItemTo = async (list: HydratedList, fromIdx: number, targetIdx: number) => {
    if (fromIdx === targetIdx || targetIdx < 0 || targetIdx >= list.items.length || reordering) return;
    const orderedIds = list.items.map((item) => item.listItemId);
    const [moved] = orderedIds.splice(fromIdx, 1);
    orderedIds.splice(targetIdx, 0, moved);
    setReordering(true);
    try {
      await reorderListItems({ listId: list._id, orderedListItemIds: orderedIds });
    } catch (err) {
      console.error("Failed to reorder list items:", err);
      onToast(errorMessage(err, "Could not reorder items."));
    } finally {
      setReordering(false);
    }
  };

  const handleMoveItem = async (list: HydratedList, index: number, direction: -1 | 1) => {
    await handleMoveItemTo(list, index, index + direction);
  };

  const handleUndoRemove = async () => {
    if (!undoRemoved) return;
    try {
      await addItemToList({
        listId: undoRemoved.listId,
        itemStatus: undoRemoved.item.itemStatus,
        itemId: undoRemoved.item.itemId,
        note: undoRemoved.item.note,
      });
      setUndoRemoved(null);
      onToast(`Restored "${undoRemoved.item.title}".`);
    } catch (err) {
      onToast(errorMessage(err, "Could not undo removal."));
    }
  };

  const journalItems = useMemo(() => {
    if (!workspace) return [];
    return [
      ...workspace.library.map((item) => ({ status: "library" as const, item, date: item.dateWatched })),
      ...workspace.currently.map((item) => ({ status: "currently" as const, item, date: item.dateStarted })),
      ...workspace.wishlist.map((item) => ({ status: "wishlist" as const, item, date: item.dateAdded })),
      ...(workspace.dnf ?? []).map((item) => ({ status: "dnf" as const, item, date: item.dateDropped })),
    ].sort((a, b) => b.date - a.date);
  }, [workspace]);

  const addBatch = useMutation(api.lists.addItemsToList);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("recent");
  const [limit, setLimit] = useState(40);
  const resetFilters = () => {
    setQuery(""); setKind(""); setStatus(""); setSort("recent"); setLimit(40);
  };
  const closePicker = () => {
    setAddPickerOpen(false);
    setSelectedAddKeys(new Set());
    pickerButton.current?.focus();
  };
  const handleAddSelectedItems = async (listId: Id<"lists">) => {
    if (!selectedAddKeys.size || addingItems) return;
    setAddingItems(true);
    try {
      const byKey = new Map(journalItems.map(row => [row.status + ":" + row.item._id, row]));
      const items = Array.from(selectedAddKeys).flatMap(key => {
        const row = byKey.get(key);
        return row ? [{itemStatus: row.status, itemId: row.item._id}] : [];
      });
      const { added, skipped } = items.length ? await addBatch({listId, items}) : {added: 0, skipped: 0};
      const unavailable = selectedAddKeys.size - items.length;
      closePicker();
      onToast(`Added ${added} ${added === 1 ? "item" : "items"}.` +
        (skipped ? ` ${skipped} already in list.` : "") +
        (unavailable ? ` ${unavailable} no longer available.` : ""));
    } catch (err) {
      onToast(errorMessage(err, "Could not add some items."));
    } finally {
      setAddingItems(false);
    }
  };

  const handleRemoveItem = async (listId: Id<"lists">, item: HydratedListItem, index: number) => {
    setRemovingItemId(item.itemId);
    try {
      await removeItemFromList({ listId, itemId: item.itemId });
      if (editingNoteId === item.listItemId) {
        setEditingNoteId(null);
      }
      setUndoRemoved({ listId, item, index });
      onToast(`Removed "${item.title}" from list.`);
    } catch (err) {
      console.error("Failed to remove item from list:", err);
      onToast(errorMessage(err, "Could not remove item from list."));
    } finally {
      setRemovingItemId(null);
    }
  };

  const startEditNote = (item: HydratedListItem) => {
    setEditingNoteId(item.listItemId);
    setNoteDraft(item.note ?? "");
  };

  const handleSaveNote = async (listItemId: Id<"listItems">) => {
    setSavingNote(true);
    try {
      await updateListItemNote({ listItemId, note: noteDraft });
      setEditingNoteId(null);
      onToast(noteDraft.trim() ? "Note saved." : "Note cleared.");
    } catch (err) {
      console.error("Failed to update list item note:", err);
      onToast(errorMessage(err, "Could not save note."));
    } finally {
      setSavingNote(false);
    }
  };

  // =========================================================================
  // Detail View (opened list)
  // =========================================================================
  if (selectedList) {
    const mix = getMediaMix(selectedList.items);

    return (
      <div className="flex flex-col gap-5 pb-12">
        <section className="page-sheet">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <button
              type="button"
              onClick={closeList}
              className="btn btn-ghost btn-sm"
            >
              ← All lists
            </button>
            <div className="flex items-center gap-2">
              {selectedList.visibility === "public" && (
                <button
                  type="button"
                  onClick={() => void copyShareLink(selectedList)}
                  disabled={
                    copyFeedback?.id === selectedList._id &&
                    copyFeedback.state === "copying"
                  }
                  className="btn btn-ghost btn-sm"
                  title={shareLinkUrl(selectedList._id)}
                >
                  {copyFeedback?.id === selectedList._id &&
                  copyFeedback.state === "copied"
                    ? "Copied!"
                    : copyFeedback?.id === selectedList._id &&
                        copyFeedback.state === "error"
                      ? "Copy failed"
                      : "Copy link"}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                ref={pickerButton} aria-expanded={addPickerOpen} aria-disabled={addingItems}
                onClick={() => { if (!addingItems) { resetFilters(); setAddPickerOpen(!addPickerOpen); setSelectedAddKeys(new Set()); } }}
              >
                {addPickerOpen ? "Close picker" : "Add items"}
              </button>
              <button
                type="button"
                onClick={() => toggleEditList(selectedList)}
                className={`btn btn-sm ${editingList ? "btn-primary" : "btn-ghost"}`}
              >
                {editingList ? "Close edit" : "Edit list"}
              </button>
            </div>
          </div>

          {selectedList.visibility === "public" && copyFeedback?.id === selectedList._id &&
            copyFeedback.state === "error" && (
              <input
                className="input mb-3"
                aria-label="Public list URL"
                readOnly
                value={shareLinkUrl(selectedList._id)}
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl sm:text-4xl break-words">{selectedList.name}</h1>
            {selectedList.isRanked && <RankedBadge />}
            <VisibilityBadge visibility={selectedList.visibility} />
          </div>

          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-sm opacity-75">
            <span>
              {selectedList.items.length}{" "}
              {selectedList.items.length === 1 ? "item" : "items"}
            </span>
            {mix.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="flex flex-wrap items-center gap-2">
                  {mix.map(({ type, count }) => (
                    <span
                      key={type}
                      className={`type-${type} inline-flex items-center gap-1`}
                    >
                      <span
                        className="lb-type-dot"
                        style={{ background: "var(--type-accent)" }}
                        aria-hidden="true"
                      />
                      <span>{mediaCountLabel(type, count)}</span>
                    </span>
                  ))}
                </span>
              </>
            )}
          </div>

          {selectedList.description && !editingList && (
            <p className="margin-note mt-3 whitespace-pre-line">
              {selectedList.description}
            </p>
          )}

          {editingList && (
            <form
              onSubmit={(e) => void handleUpdateList(e, selectedList._id)}
              className="mt-4 pt-4 flex flex-col gap-3"
              style={{ borderTop: "1px solid var(--app-rule)" }}
            >
              <div>
                <label className="block text-xs opacity-75 mb-1">List name *</label>
                <input
                  type="text"
                  className="input w-full"
                  maxLength={80}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="List name"
                  required
                />
              </div>

              <div>
                <label className="block text-xs opacity-75 mb-1">
                  Description (optional)
                </label>
                <textarea
                  className="input w-full resize-none"
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="What ties these picks together?"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none w-fit">
                <input
                  type="checkbox"
                  checked={editIsRanked}
                  onChange={(e) => setEditIsRanked(e.target.checked)}
                />
                <span>Ranked list (#1, #2, #3…)</span>
              </label>

              <VisibilityField value={editVisibility} onChange={setEditVisibility} />

              <div>
                <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none w-fit">
                  <input
                    type="checkbox"
                    checked={editShowUsername}
                    onChange={(e) => setEditShowUsername(e.target.checked)}
                  />
                  <span>Show my username on this list</span>
                </label>
                <p className="margin-note mt-1">
                  Uncheck to make this list anonymous. Anonymous lists are hidden from your profile and friend activity.
                </p>
              </div>

              {editError && <div className="error-banner">{editError}</div>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div>
                  {!confirmingDelete ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: "var(--color-negative)" }}
                      disabled={savingEdit || deletingList}
                      onClick={() => setConfirmingDelete(true)}
                    >
                      Delete list
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs opacity-80">
                        Delete list? Items stay in your journal.
                      </span>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={deletingList}
                        onClick={() => void handleDeleteList(selectedList)}
                      >
                        {deletingList ? "Deleting…" : "Confirm delete"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={deletingList}
                        onClick={() => setConfirmingDelete(false)}
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={savingEdit || deletingList}
                    onClick={() => toggleEditList(selectedList)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={savingEdit || deletingList}
                  >
                    {savingEdit ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>

        {undoRemoved && undoRemoved.listId === selectedList._id && (
          <div className="import-summary-card flex flex-wrap items-center justify-between gap-2" role="status">
            <span className="text-sm">Removed “{undoRemoved.item.title}”.</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleUndoRemove()}>
              Undo remove
            </button>
          </div>
        )}

        {addPickerOpen && (
          <section className="page-sheet" aria-label="Add from journal" onKeyDown={event => {
            if (event.key === "Escape" && !addingItems) { event.stopPropagation(); closePicker(); }
          }}>
            <h2 className="text-xl mb-3">Add from journal</h2>
            {(() => {
              const existing = new Set(selectedList.items.map(i => i.itemId));
              const available = journalItems.filter(row => !existing.has(row.item._id));
              const needle = query.trim().toLowerCase();
              const matches = available.filter(row =>
                (!kind || row.item.type === kind) && (!status || row.status === status) &&
                [row.item.title, row.item.creator].some(value => value?.toLowerCase().includes(needle)));
              if (sort === "title") matches.sort((a,b) => a.item.title.localeCompare(b.item.title));
              const shown = matches.slice(0, limit);
              const shownKeys = shown.map(row => row.status + ":" + row.item._id);
              const combined = new Set([...selectedAddKeys, ...shownKeys]);
              return (
                <fieldset disabled={addingItems} className="min-w-0">
                  <input autoFocus type="search" className="input" placeholder="Search titles or creators"
                    aria-label="Search titles or creators" value={query} onChange={e => {setQuery(e.target.value); setLimit(40);}} />
                  <div className="picker-filters">
                    <select className="select" aria-label="Media type" value={kind} onChange={e => {setKind(e.target.value); setLimit(40);}}>
                      <option value="">All media</option>
                      {MEDIA_TYPE_ORDER.map(type => <option key={type} value={type}>{mediaShortLabel(type)}</option>)}
                    </select>
                    <select className="select" aria-label="Journal status" value={status} onChange={e => {setStatus(e.target.value); setLimit(40);}}>
                      <option value="">All statuses</option>
                      {(["library","currently","wishlist","dnf"] as const).map(mode => <option key={mode} value={mode}>{statusLabel(mode)}</option>)}
                    </select>
                    <select className="select" aria-label="Sort results" value={sort} onChange={e => setSort(e.target.value)}>
                      <option value="recent">Recent</option><option value="title">A–Z</option>
                    </select>
                  </div>
                  <div className="flex justify-between items-center flex-wrap gap-1">
                    <span role="status">{shown.length} of {matches.length} matches</span>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={!shown.length || combined.size > 100 || combined.size === selectedAddKeys.size}
                      onClick={() => setSelectedAddKeys(combined)}>Select shown</button>
                  </div>
                  <div className="picker-results" key={JSON.stringify([query,kind,status,sort])}>
                    {!available.length ? <p>{journalItems.length ? "Everything in your journal is already on this list." : "Your journal is empty."}</p> :
                      !shown.length && <p>No matches. <button className="btn btn-ghost" type="button" onClick={resetFilters}>Reset filters</button></p>}
                    {shown.map(({item, status: mode}, index) => {
                      const key = shownKeys[index];
                      const checked = selectedAddKeys.has(key);
                      return <label key={key} className="picker-row">
                        {item.posterUrl && <img alt="" src={item.posterUrl} loading="lazy" referrerPolicy="no-referrer" />}
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate">{item.title}</strong>
                          <span className="block truncate text-sm opacity-75">{[item.creator, mediaShortLabel(item.type), statusLabel(mode)].filter(Boolean).join(" · ")}</span>
                        </span>
                        <input type="checkbox" checked={checked} disabled={!checked && selectedAddKeys.size >= 100}
                          onChange={e => {
                            const next = new Set(selectedAddKeys);
                            if (e.target.checked) next.add(key); else next.delete(key);
                            setSelectedAddKeys(next);
                          }} />
                      </label>;
                    })}
                    {shown.length < matches.length && <button type="button" className="btn btn-secondary w-full" onClick={() => setLimit(limit + 40)}>Show more</button>}
                  </div>
                  <div className="picker-footer">
                    <span aria-live="polite">{selectedAddKeys.size}/100 selected</span>
                    <button className="btn btn-ghost btn-sm" type="button" disabled={!selectedAddKeys.size} onClick={() => setSelectedAddKeys(new Set())}>Clear</button>
                    <button className="btn btn-primary btn-sm" type="button" disabled={!selectedAddKeys.size} onClick={() => void handleAddSelectedItems(selectedList._id)}>
                      {addingItems ? "Adding…" : `Add ${selectedAddKeys.size}`}
                    </button>
                  </div>
                </fieldset>
              );
            })()}
          </section>
        )}

        <section className="page-sheet">
          {selectedList.items.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center gap-2">
              <p className="text-lg">This list is empty.</p>
              <p className="margin-note max-w-md">
                Tap “Add items” above or open an entry in your journal and use “Add to list”.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {selectedList.items.map((item, idx) => {
                const rating = formatListItemRating(item);
                const isEditingNote = editingNoteId === item.listItemId;
                const isRemoving = removingItemId === item.itemId;
                const canInspect = Boolean(onInspectItem);

                return (
                  <div
                    key={item.listItemId}
                    className="rounded-xl p-3 flex flex-col gap-2"
                    style={{
                      background: "var(--paper-raised)",
                      border: "1px solid var(--app-border)",
                    }}
                    onDragOver={(e) => { if (dragIndex !== null) e.preventDefault(); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) void handleMoveItemTo(selectedList, dragIndex, idx);
                      setDragIndex(null);
                    }}
                  >
                    <div className="flex flex-wrap items-start gap-3">
                      <span
                        className="drag-handle shrink-0 pt-1 cursor-grab select-none"
                        draggable
                        onDragStart={() => setDragIndex(idx)}
                        onDragEnd={() => setDragIndex(null)}
                        title="Drag to reorder"
                        aria-hidden="true"
                      >
                        ⠿
                      </span>
                      {selectedList.isRanked && (
                        <span
                          className="shrink-0 w-8 pt-1 text-center text-lg leading-none"
                          style={{
                            color: idx < 3 ? "var(--color-primary)" : "var(--app-muted)",
                            fontFamily: "var(--font-hand)",
                          }}
                          aria-label={`Rank ${idx + 1}`}
                        >
                          #{idx + 1}
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={!canInspect}
                        onClick={() => onInspectItem?.(item.itemStatus, item.itemId)}
                        className={`flex items-start gap-3 min-w-0 flex-1 text-left bg-transparent border-0 p-0 text-inherit ${
                          canInspect ? "cursor-pointer hover:opacity-90" : "cursor-default"
                        }`}
                        style={{ font: "inherit" }}
                      >
                        <div
                          className={`type-${item.type} w-11 shrink-0 rounded-md overflow-hidden flex items-center justify-center`}
                          style={{
                            aspectRatio: "2 / 3",
                            border: "1px solid var(--app-border)",
                            background: item.posterUrl
                              ? "var(--paper-surface)"
                              : "linear-gradient(145deg, color-mix(in srgb, var(--type-accent, var(--color-primary)) 22%, var(--paper-surface)), var(--desk))",
                          }}
                        >
                          {item.posterUrl ? (
                            <img
                              src={item.posterUrl}
                              alt={item.title}
                              className="w-full h-full object-cover block"
                              loading="lazy"
                            />
                          ) : (
                            <span className="text-lg" aria-hidden="true">
                              {mediaFallbackEmoji(item.type)}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-lg leading-snug break-words">
                              {item.title}
                            </span>
                            {item.creator && (
                              <span className="text-sm opacity-65 truncate max-w-full">
                                {item.creator}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            <span
                              className={`type-${item.type} inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs`}
                              style={{
                                background: "var(--paper-surface)",
                                border: "1px solid var(--app-border)",
                                color: "var(--app-muted)",
                              }}
                            >
                              <span
                                className="lb-type-dot"
                                style={{ background: "var(--type-accent)" }}
                                aria-hidden="true"
                              />
                              {mediaShortLabel(item.type)}
                            </span>

                            <StatusTag status={item.itemStatus} />

                            {rating && (
                              <span
                                className="inline-flex items-center px-2 py-0.5 rounded-full text-xs"
                                style={{
                                  background: "var(--paper-surface)",
                                  border: "1px solid var(--app-border)",
                                  color: "var(--app-text)",
                                }}
                                title={rating.title}
                              >
                                {rating.label}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0 max-sm:w-full max-sm:justify-end">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: "0.2rem 0.45rem" }}
                          disabled={idx === 0 || reordering || isRemoving}
                          onClick={() => void handleMoveItem(selectedList, idx, -1)}
                          aria-label={`Move ${item.title} up`}
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: "0.2rem 0.45rem" }}
                          disabled={
                            idx === selectedList.items.length - 1 ||
                            reordering ||
                            isRemoving
                          }
                          onClick={() => void handleMoveItem(selectedList, idx, 1)}
                          aria-label={`Move ${item.title} down`}
                          title="Move down"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{
                            padding: "0.2rem 0.5rem",
                            color: "var(--color-negative)",
                          }}
                          disabled={isRemoving}
                          onClick={() => void handleRemoveItem(selectedList._id, item, idx)}
                          aria-label={`Remove ${item.title} from list`}
                          title="Remove from list"
                        >
                          ×
                        </button>
                      </div>
                    </div>

                    {/* Per-list note row */}
                    <div
                      className={selectedList.isRanked ? "pl-11 sm:pl-[6.25rem]" : "pl-14"}
                    >
                      {isEditingNote ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSaveNote(item.listItemId);
                          }}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            className="input flex-1 min-w-[12rem]"
                            style={{ padding: "0.32rem 0.6rem", fontSize: "0.86rem" }}
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                setEditingNoteId(null);
                              }
                            }}
                            placeholder="Add a note about why this belongs here…"
                            autoFocus
                          />
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={savingNote}
                          >
                            {savingNote ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={savingNote}
                            onClick={() => setEditingNoteId(null)}
                          >
                            Cancel
                          </button>
                        </form>
                      ) : item.note ? (
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p
                            className="text-sm italic break-words flex-1 min-w-0"
                            style={{ color: "var(--app-muted)" }}
                          >
                            “{item.note}”
                          </p>
                          <button
                            type="button"
                            className="text-xs opacity-65 hover:opacity-100 underline bg-transparent border-0 cursor-pointer p-0 text-inherit shrink-0"
                            onClick={() => startEditNote(item)}
                          >
                            Edit note
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="text-xs opacity-55 hover:opacity-100 bg-transparent border-0 cursor-pointer p-0 text-inherit"
                          onClick={() => startEditNote(item)}
                        >
                          + Add list note
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // Overview Grid View
  // =========================================================================
  return (
    <div className="flex flex-col gap-5 pb-12">
      <section className="page-sheet">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-4xl">Lists</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (creating ? setCreating(false) : openCreateForm())}
              className="btn btn-primary btn-sm"
            >
              {creating ? "Cancel" : "+ New list"}
            </button>
            <button type="button" onClick={onBack} className="btn btn-ghost btn-sm">
              ← Back
            </button>
          </div>
        </div>

        {creating && (
          <form
            onSubmit={(e) => void handleCreateList(e)}
            className="mt-4 p-4 rounded-xl flex flex-col gap-3"
            style={{
              background: "var(--paper-raised)",
              border: "1px solid var(--app-border)",
            }}
          >
            <h2 className="text-xl">New list</h2>

            <div>
              <label className="block text-xs opacity-75 mb-1">Name *</label>
              <input
                type="text"
                className="input w-full"
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder='e.g. "Autumn Comfort", "Best of 2026", "Co-op Nights"'
                autoFocus
                required
              />
            </div>

            <div>
              <label className="block text-xs opacity-75 mb-1">
                Description (optional)
              </label>
              <textarea
                className="input w-full resize-none"
                rows={2}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="A short note about the mood, theme, or rules for this list…"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none w-fit">
              <input
                type="checkbox"
                checked={newIsRanked}
                onChange={(e) => setNewIsRanked(e.target.checked)}
              />
              <span>Ranked list (#1, #2, #3…)</span>
            </label>

            <VisibilityField value={newVisibility} onChange={setNewVisibility} />

            <div>
              <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none w-fit">
                <input
                  type="checkbox"
                  checked={newShowUsername}
                  onChange={(e) => setNewShowUsername(e.target.checked)}
                />
                <span>Show my username on this list</span>
              </label>
              <p className="margin-note mt-1">
                Uncheck to make this list anonymous. Anonymous lists are hidden from your profile and friend activity.
              </p>
            </div>

            {createError && <div className="error-banner">{createError}</div>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={savingCreate}
                onClick={() => setCreating(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={savingCreate}
              >
                {savingCreate ? "Creating…" : "Create list"}
              </button>
            </div>
          </form>
        )}
      </section>

      <a
        href="/?status=wishlist"
        className="page-sheet flex items-center justify-between gap-3 transition-transform hover:-translate-y-0.5"
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigateClientPath("/?status=wishlist");
        }}
      >
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl">Wishlist</h2>
            {workspace && (
              <VisibilityBadge visibility={workspace.settings.shareWishlist && workspace.settings.profilePrivacy !== "private" ? "friends" : "private"} />
            )}
          </div>
          <p className="margin-note">
            {workspace && `${workspace.wishlist.length} ${workspace.wishlist.length === 1 ? "item" : "items"} · `}
            Updates automatically from your journal
          </p>
        </div>
        <span aria-hidden="true">→</span>
      </a>

      {listsLoading ? (
        <section className="page-sheet">
          <p className="margin-note">Loading lists…</p>
        </section>
      ) : lists.length === 0 ? (
        <section className="page-sheet py-10 text-center flex flex-col items-center gap-3">
          <div className="text-3xl" aria-hidden="true">
            📚✨
          </div>
          <h2 className="text-2xl">Start your first cross-media list</h2>
          <p className="margin-note max-w-md">
            Mix movies, TV shows, books, video games, and board games in one place — try{" "}
            <em>“Autumn Comfort”</em>, <em>“Best of 2026”</em>, or{" "}
            <em>“Co-op Nights”</em>.
          </p>
          {!creating && (
            <button
              type="button"
              onClick={openCreateForm}
              className="btn btn-primary btn-sm mt-1"
            >
              + Create your first list
            </button>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {lists.map((list) => {
            const mix = getMediaMix(list.items);
            return (
              <button
                key={list._id}
                type="button"
                onClick={() => openList(list)}
                className="page-sheet text-left flex flex-col gap-3 cursor-pointer transition-transform hover:-translate-y-0.5"
                style={{
                  font: "inherit",
                  color: "inherit",
                }}
              >
                <ListCollage items={list.items} />

                <div className="flex flex-col gap-1 min-w-0 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-2xl truncate">{list.name}</h2>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {list.isRanked && <RankedBadge />}
                      <VisibilityBadge visibility={list.visibility} />
                    </div>
                  </div>

                  <div className="text-sm opacity-75">
                    {list.items.length}{" "}
                    {list.items.length === 1 ? "item" : "items"}
                  </div>

                  {list.description && (
                    <p
                      className="text-sm opacity-75 overflow-hidden"
                      style={{
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        color: "var(--app-muted)",
                      }}
                    >
                      {list.description}
                    </p>
                  )}

                  {mix.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-xs opacity-80">
                      {mix.map(({ type, count }) => (
                        <span
                          key={type}
                          className={`type-${type} inline-flex items-center gap-1`}
                        >
                          <span
                            className="lb-type-dot"
                            style={{ background: "var(--type-accent)" }}
                            aria-hidden="true"
                          />
                          <span>{mediaCountLabel(type, count)}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
