import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { FriendRelation, FriendSummary, PublicProfileData } from "./types";
import ProfilePage from "./ProfilePage";

interface FriendsPageProps {
  onToast: (msg: string) => void;
  onOpenUsernameProfile?: (username: string) => void;
  /** Friend activity feed, rendered by App so the desktop sidebar and this page share it. */
  activitySection?: ReactNode;
}

function AvatarCircle({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const initials = (name || "?")
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  if (avatarUrl) {
    return <img src={avatarUrl} alt="" className="friend-avatar" loading="lazy" decoding="async" />;
  }
  return (
    <div className="friend-avatar-placeholder" aria-hidden="true">
      {initials}
    </div>
  );
}

const SEARCH_MIN_CHARS = 2;
const SEARCH_DEBOUNCE_MS = 300;

/** Returns `value` once it has stopped changing for `delayMs`. */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ConvexError && typeof err.data === "string") return err.data;
  return fallback;
}

export default function FriendsPage({
  onToast,
  onOpenUsernameProfile,
  activitySection,
}: FriendsPageProps) {
  const [searchText, setSearchText] = useState("");
  const debouncedSearch = useDebouncedValue(searchText.trim(), SEARCH_DEBOUNCE_MS);
  const searchNeedle = debouncedSearch.replace(/^@+/, "");
  const searchActive = searchNeedle.length >= SEARCH_MIN_CHARS;
  const [viewedUserId, setViewedUserId] = useState<string | null>(null);
  const [confirmRemovalId, setConfirmRemovalId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const liveFriendsData = useQuery(api.users.getFriendsData, {});
  const liveSearchResults = useQuery(
    api.users.searchUsers,
    searchActive ? { query: debouncedSearch } : "skip"
  );
  const livePublicProfile = useQuery(
    api.users.getPublicProfile,
    viewedUserId ? { targetUserId: viewedUserId as Id<"users"> } : "skip"
  );

  const sendFriendRequest = useMutation(api.users.sendFriendRequest);
  const respondToFriendRequest = useMutation(api.users.respondToFriendRequest);
  const removeFriend = useMutation(api.users.removeFriend);

  const friends: FriendSummary[] = liveFriendsData?.friends ?? [];
  const incomingRequests: FriendSummary[] = liveFriendsData?.incomingRequests ?? [];
  const outgoingRequests: FriendSummary[] = liveFriendsData?.outgoingRequests ?? [];
  const searchResults: FriendSummary[] = searchActive ? (liveSearchResults ?? []) : [];
  const searchTyped = searchText.trim().replace(/^@+/, "");
  const searchPending =
    searchTyped.length >= SEARCH_MIN_CHARS &&
    (searchText.trim() !== debouncedSearch || liveSearchResults === undefined);

  const openUserProfile = (user: { userId: string; username?: string }) => {
    if (user.username && onOpenUsernameProfile) {
      onOpenUsernameProfile(user.username);
      return;
    }
    setViewedUserId(user.userId);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSendRequest = async (targetUserId: string) => {
    setBusyId(targetUserId);
    try {
      await sendFriendRequest({ targetUserId: targetUserId as Id<"users"> });
      onToast("Friend request sent.");
    } catch (err) {
      console.error("Failed to send friend request:", err);
      onToast(errorMessage(err, "Could not send friend request."));
    } finally {
      setBusyId(null);
    }
  };

  const handleRespond = async (
    targetUserId: string,
    friendshipId: string | undefined,
    accept: boolean
  ) => {
    setBusyId(targetUserId);
    try {
      if (!friendshipId) return;
      await respondToFriendRequest({
        friendshipId: friendshipId as Id<"friendships">,
        accept,
      });
      onToast(accept ? "Friend request accepted!" : "Request declined.");
    } catch (err) {
      console.error("Failed to respond to request:", err);
      onToast(errorMessage(err, "Could not update request."));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (
    targetUserId: string,
    friendshipId: string | undefined,
    label = "Removed friend."
  ) => {
    setBusyId(targetUserId);
    try {
      if (!friendshipId) return;
      await removeFriend({ friendshipId: friendshipId as Id<"friendships"> });
      setConfirmRemovalId(null);
      onToast(label);
    } catch (err) {
      console.error("Failed to remove friend:", err);
      onToast(errorMessage(err, "Could not remove friend."));
    } finally {
      setBusyId(null);
    }
  };

  const removalAction = (userId: string, friendshipId: string | undefined, name: string) => (
    confirmRemovalId === friendshipId ? (
      <div className="flex items-center gap-2 flex-wrap" role="group" aria-label={`Remove ${name} as a friend?`}>
        <span className="text-sm opacity-75">Remove {name}?</span>
        <button type="button" className="btn btn-danger btn-sm" disabled={busyId !== null}
          onClick={() => void handleRemove(userId, friendshipId)}>
          {busyId === userId ? "…" : "Confirm removal"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null}
          onClick={() => setConfirmRemovalId(null)}>Cancel</button>
      </div>
    ) : (
      <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null || !friendshipId}
        aria-label={`Remove ${name}`} onClick={() => setConfirmRemovalId(friendshipId ?? null)}>
        Remove
      </button>
    )
  );

  // Viewing another person's profile
  if (viewedUserId) {
    const profile: PublicProfileData | null | undefined = livePublicProfile;

    if (profile === undefined) {
      return (
        <div className="page-sheet">
          <p className="margin-note">Loading profile…</p>
        </div>
      );
    }

    if (!profile) {
      return (
        <div className="page-sheet">
          <p className="margin-note">Profile not found.</p>
          <button
            type="button"
            className="btn btn-ghost btn-sm mt-3"
            onClick={() => setViewedUserId(null)}
          >
            ← Back to Friends
          </button>
        </div>
      );
    }

    const renderProfileRelationAction = (rel: FriendRelation) => {
      const disabled = busyId === profile.userId;
      if (rel === "accepted") {
        return removalAction(profile.userId, profile.friendshipId, profile.settings.displayName ?? "friend");
      }
      if (rel === "pending_outgoing") {
        return (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={disabled}
            onClick={() =>
              void handleRemove(profile.userId, profile.friendshipId, "Request cancelled.")
            }
          >
            Request sent · Cancel
          </button>
        );
      }
      if (rel === "pending_incoming") {
        return (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={disabled}
              aria-label={`Accept friend request from ${profile.settings.displayName ?? "this user"}`}
              onClick={() => void handleRespond(profile.userId, profile.friendshipId, true)}
            >
              Accept
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={disabled}
              aria-label={`Decline friend request from ${profile.settings.displayName ?? "this user"}`}
              onClick={() => void handleRespond(profile.userId, profile.friendshipId, false)}
            >
              Decline
            </button>
          </>
        );
      }
      return (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={disabled}
          aria-label={`Add ${profile.settings.displayName ?? "this user"} as friend`}
          onClick={() => void handleSendRequest(profile.userId)}
        >
          + Add friend
        </button>
      );
    };

    return (
      <ProfilePage
        entries={profile.library}
        settings={profile.settings}
        wishlistFriendshipId={profile.wishlistFriendshipId}
        readOnly
        locked={!profile.canViewFull}
        lockedMessage={
          profile.privacy === "private"
            ? "This journal is private."
            : profile.relation === "pending_outgoing"
            ? "Friend request sent. Their journal will appear here once they accept."
            : profile.relation === "pending_incoming"
            ? "Accept their friend request to see their journal."
            : "Add them as a friend to see their journal and ratings."
        }
        backLabel="← Back to Friends"
        headerAction={renderProfileRelationAction(profile.relation)}
        onBack={() => setViewedUserId(null)}
        onToast={onToast}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-12">
      <section className="page-sheet">
        <input
          type="search"
          className="input w-full"
          aria-label="Find people by name or username"
          placeholder="Find people by name or @username…"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />

        {searchTyped.length > 0 && searchTyped.length < SEARCH_MIN_CHARS && (
          <p className="margin-note mt-3">Type at least {SEARCH_MIN_CHARS} characters to search.</p>
        )}

        {searchTyped.length >= SEARCH_MIN_CHARS && (
          <div className="mt-4 flex flex-col gap-2">
            <h2 className="text-sm font-semibold opacity-70">Search results</h2>
            {searchPending && searchResults.length === 0 ? (
              <p className="margin-note">Searching…</p>
            ) : searchResults.length === 0 ? (
              <p className="margin-note">No matching profiles found.</p>
            ) : (
              <div className="friends-list">
                {searchResults.map((user) => (
                  <div className="friend-row" key={user.userId}>
                    <button
                      type="button"
                      className="friend-row-main"
                      onClick={() => openUserProfile(user)}
                    >
                      <AvatarCircle name={user.displayName} avatarUrl={user.avatarUrl} />
                      <div className="min-w-0 flex-1 text-left">
                        <div className="flex items-baseline gap-2">
                          <strong className="truncate">{user.displayName}</strong>
                          {user.username && (
                            <span className="text-xs opacity-60">@{user.username}</span>
                          )}
                        </div>
                        {user.bio && <p className="friend-bio-snippet">{user.bio}</p>}
                      </div>
                    </button>

                    <div className="friend-row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`View profile for ${user.displayName}`}
                        onClick={() => openUserProfile(user)}
                      >
                        Profile
                      </button>
                      {user.relation === "none" && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === user.userId}
                          onClick={() => void handleSendRequest(user.userId)}
                        >
                          Add
                        </button>
                      )}
                      {user.relation === "pending_outgoing" && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === user.userId}
                          onClick={() =>
                            void handleRemove(user.userId, user.friendshipId, "Request cancelled.")
                          }
                        >
                          Pending
                        </button>
                      )}
                      {user.relation === "pending_incoming" && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === user.userId}
                          aria-label={`Accept friend request from ${user.displayName}`}
                          onClick={() => void handleRespond(user.userId, user.friendshipId, true)}
                        >
                          Accept
                        </button>
                      )}
                      {user.relation === "accepted" && (
                        <span className="text-xs opacity-70 px-2">Friends ✓</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Incoming & outgoing friend requests */}
      {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
        <section className="page-sheet almanac-section">
          <h2 className="stats-section-title">Friend Requests</h2>

          {incomingRequests.length > 0 && (
            <div className="friends-list">
              {incomingRequests.map((req) => (
                <div className="friend-row" key={req.userId}>
                  <button
                    type="button"
                    className="friend-row-main"
                    onClick={() => openUserProfile(req)}
                  >
                    <AvatarCircle name={req.displayName} avatarUrl={req.avatarUrl} />
                    <div className="min-w-0 flex-1 text-left">
                      <div className="flex items-baseline gap-2">
                        <strong className="truncate">{req.displayName}</strong>
                        {req.username && (
                          <span className="text-xs opacity-60">@{req.username}</span>
                        )}
                      </div>
                      <span className="text-xs opacity-65">Wants to be friends</span>
                    </div>
                  </button>
                  <div className="friend-row-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyId === req.userId}
                      aria-label={`Accept friend request from ${req.displayName}`}
                      onClick={() => void handleRespond(req.userId, req.friendshipId, true)}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busyId === req.userId}
                      aria-label={`Decline friend request from ${req.displayName}`}
                      onClick={() => void handleRespond(req.userId, req.friendshipId, false)}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {outgoingRequests.length > 0 && (
            <div className={incomingRequests.length > 0 ? "mt-4" : ""}>
              <p className="text-xs opacity-65 mb-2">Sent requests</p>
              <div className="friends-list">
                {outgoingRequests.map((req) => (
                  <div className="friend-row" key={req.userId}>
                    <button
                      type="button"
                      className="friend-row-main"
                      onClick={() => openUserProfile(req)}
                    >
                      <AvatarCircle name={req.displayName} avatarUrl={req.avatarUrl} />
                      <div className="min-w-0 flex-1 text-left">
                        <div className="flex items-baseline gap-2">
                          <strong className="truncate">{req.displayName}</strong>
                          {req.username && (
                            <span className="text-xs opacity-60">@{req.username}</span>
                          )}
                        </div>
                        <span className="text-xs opacity-65">Pending approval</span>
                      </div>
                    </button>
                    <div className="friend-row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busyId === req.userId}
                        onClick={() =>
                          void handleRemove(req.userId, req.friendshipId, "Request cancelled.")
                        }
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Accepted Friends */}
      <section className="page-sheet almanac-section">
        <h2 className="stats-section-title">
          Your Friends {friends.length > 0 ? `(${friends.length})` : ""}
        </h2>

        {liveFriendsData === undefined ? (
          <p className="margin-note" role="status">Loading friends…</p>
        ) : friends.length === 0 ? (
          <p className="margin-note">
            No friends yet. Search by name or @username above to connect and see their profiles.
          </p>
        ) : (
          <div className="friends-list">
            {friends.map((friend) => (
              <div className="friend-row accepted-friend" key={friend.userId}>
                <button
                  type="button"
                  className="friend-row-main"
                  onClick={() => openUserProfile(friend)}
                >
                  <AvatarCircle name={friend.displayName} avatarUrl={friend.avatarUrl} />
                  <div className="min-w-0 flex-1 text-left">
                    <div className="flex items-baseline gap-2">
                      <strong className="truncate">{friend.displayName}</strong>
                      {friend.username && (
                        <span className="text-xs opacity-60">@{friend.username}</span>
                      )}
                    </div>
                    {friend.bio && <p className="friend-bio-snippet">{friend.bio}</p>}
                  </div>
                </button>
                <div className="friend-row-actions">
                  <button type="button" className="btn btn-ghost friend-more"
                    aria-label={`Actions for ${friend.displayName}`} popoverTarget={`actions-${friend.userId}`}>•••</button>
                  <div id={`actions-${friend.userId}`} popover="auto" className="friend-popover"
                    onToggle={event => {
                      if (event.currentTarget.matches(":popover-open")) setConfirmRemovalId(null);
                    }}
                    onClick={event => {
                      if (confirmRemovalId === friend.friendshipId && (event.target as Element).closest("button")) event.currentTarget.hidePopover();
                    }}>
                    <strong>{friend.displayName}</strong>
                    {removalAction(friend.userId, friend.friendshipId, friend.displayName)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {activitySection}
    </div>
  );
}
