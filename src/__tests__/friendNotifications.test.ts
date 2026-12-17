/* eslint-disable @typescript-eslint/no-floating-promises */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_SEEN_ACTIVITY_IDS,
  friendActivitySeenKey,
  getFriendNotificationState,
  getUnseenActivityIds,
  hasUnseenActivity,
  markFriendActivitySeen,
  mergeSeenActivityIds,
  parseSeenActivityIds,
  readSeenActivityIds,
  subscribeSeenActivity,
} from "../friendNotifications";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("friend notification dot helpers", () => {
  it("parses stored seen IDs defensively", () => {
    assert.equal(parseSeenActivityIds(null), null);
    assert.equal(parseSeenActivityIds(""), null);
    assert.equal(parseSeenActivityIds("not json"), null);
    assert.equal(parseSeenActivityIds('{"a":1}'), null);
    assert.deepEqual(parseSeenActivityIds('["a", 2, "", "b"]'), ["a", "b"]);
  });

  it("treats every event as unseen when the feed was never viewed", () => {
    assert.deepEqual(getUnseenActivityIds(["a", "b"], null), ["a", "b"]);
    assert.equal(hasUnseenActivity([], null), false);
  });

  it("only flags events missing from the seen set", () => {
    assert.deepEqual(getUnseenActivityIds(["c", "a", "b"], ["a", "b"]), ["c"]);
    assert.equal(hasUnseenActivity(["a", "b"], ["b", "a", "z"]), false);
  });

  it("merges newest IDs first, dedupes, caps, and keeps identity when unchanged", () => {
    const seen = ["a", "b"];
    assert.equal(mergeSeenActivityIds(seen, ["b", "a"]), seen);
    assert.deepEqual(mergeSeenActivityIds(seen, ["c", "a"]), ["c", "a", "b"]);
    assert.deepEqual(mergeSeenActivityIds(null, []), []);
    assert.deepEqual(mergeSeenActivityIds(["x", "y", "z"], ["n"], 2), ["n", "x"]);
    const many = Array.from({ length: 100 }, (_, i) => `old-${i}`);
    const merged = mergeSeenActivityIds(many, ["new"]);
    assert.equal(merged.length, MAX_SEEN_ACTIVITY_IDS);
    assert.equal(merged[0], "new");
  });

  it("keeps the dot for pending requests even when all activity is seen", () => {
    const state = getFriendNotificationState({ incomingRequestCount: 2, activityIds: ["a"], seenIds: ["a"] });
    assert.equal(state.showDot, true);
    assert.equal(state.unseenActivityCount, 0);
    assert.equal(state.label, "2 pending friend requests");
  });

  it("shows the dot for unseen activity and combines labels", () => {
    assert.deepEqual(
      getFriendNotificationState({ incomingRequestCount: 0, activityIds: ["a", "b"], seenIds: ["a"] }),
      { incomingRequestCount: 0, unseenActivityCount: 1, showDot: true, label: "new friend activity" }
    );
    assert.equal(
      getFriendNotificationState({ incomingRequestCount: 1, activityIds: ["a"], seenIds: null }).label,
      "1 pending friend request, new friend activity"
    );
  });

  it("hides the dot when there is nothing new", () => {
    const state = getFriendNotificationState({ incomingRequestCount: 0, activityIds: ["a"], seenIds: ["a"] });
    assert.equal(state.showDot, false);
    assert.equal(state.label, null);
    assert.equal(getFriendNotificationState({ incomingRequestCount: -3, activityIds: [], seenIds: null }).showDot, false);
  });

  it("handles zero/negative caps and failed storage writes cleanly", () => {
    assert.deepEqual(mergeSeenActivityIds(["a"], ["b"], 0), []);
    assert.deepEqual(mergeSeenActivityIds(["a"], ["b"], -3), []);
    assert.deepEqual(mergeSeenActivityIds(null, ["a", "b"], 0), []);

    let notified = 0;
    const unsubscribe = subscribeSeenActivity(() => {
      notified += 1;
    });
    try {
      const failingStorage = {
        getItem: () => null,
        setItem: () => {
          throw new Error("Storage full");
        },
      };
      markFriendActivitySeen("user-failing", ["e1"], failingStorage);
      assert.equal(notified, 0, "failed writes do not notify");
      assert.equal(readSeenActivityIds("user-failing", failingStorage), null);

      markFriendActivitySeen("user-null-storage", ["e1"], null);
      assert.equal(notified, 0, "unavailable storage does not notify");

      const storage = memoryStorage();
      markFriendActivitySeen("user-empty", [], storage);
      assert.equal(storage.data.size, 0, "empty activity ids are a no-op");
      assert.equal(notified, 0);
    } finally {
      unsubscribe();
    }
  });

  it("persists seen state per user and notifies subscribers only on change", () => {
    const storage = memoryStorage();
    let notified = 0;
    const unsubscribe = subscribeSeenActivity(() => {
      notified += 1;
    });
    try {
      assert.equal(readSeenActivityIds("user-a", storage), null);
      markFriendActivitySeen("user-a", ["e1", "e2"], storage);
      assert.equal(notified, 1);
      assert.deepEqual(JSON.parse(storage.data.get(friendActivitySeenKey("user-a"))!), ["e1", "e2"]);

      const snapshot = readSeenActivityIds("user-a", storage);
      assert.equal(readSeenActivityIds("user-a", storage), snapshot, "snapshot identity is stable");

      markFriendActivitySeen("user-a", ["e2"], storage);
      assert.equal(notified, 1, "already-seen events do not rewrite storage");

      assert.equal(readSeenActivityIds("user-b", storage), null, "seen state is per user");
      assert.equal(
        getFriendNotificationState({
          incomingRequestCount: 0,
          activityIds: ["e3", "e1"],
          seenIds: readSeenActivityIds("user-a", storage),
        }).showDot,
        true
      );
    } finally {
      unsubscribe();
    }
  });
});
