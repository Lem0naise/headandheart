/* eslint-disable @typescript-eslint/no-floating-promises */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeRatingDifference,
  sortFriendsByRatingDifference,
  type FriendRatingRow,
} from "../friendRatings";

function row(overrides: Partial<FriendRatingRow> & { displayName: string; score: number }): FriendRatingRow {
  return {
    ...overrides,
  };
}

function assertClose(actual: number | null, expected: number, epsilon = 1e-10) {
  assert.ok(actual !== null, "expected a number, got null");
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `expected ${expected}, got ${actual}`
  );
}

describe("computeRatingDifference", () => {
  it("returns the normalized 2D Head & Heart distance when both sides have 2D ratings", () => {
    const viewer = { headRating: 1, heartRating: 5, score: 3 };
    const friend = row({
      displayName: "Friend",
      headRating: 5,
      heartRating: 1,
      ratingSystem: "head_heart",
      score: 3,
    });

    // Same 3.0 mean, opposite Head/Heart corners: full 4.0 difference.
    assertClose(computeRatingDifference(friend, viewer), 4);

    // Diagonal disagreement matches the 1D score difference.
    assertClose(
      computeRatingDifference(
        row({ displayName: "Diag", headRating: 5, heartRating: 5, score: 5 }),
        { headRating: 1, heartRating: 1, score: 1 }
      ),
      4
    );

    // Identical 2D ratings have zero difference.
    assert.equal(
      computeRatingDifference(
        row({ displayName: "Same", headRating: 4, heartRating: 2, score: 3 }),
        { headRating: 4, heartRating: 2, score: 3 }
      ),
      0
    );

    // Smaller off-diagonal disagreement: (1, -1) normalized by sqrt(2) = 1.
    assertClose(
      computeRatingDifference(
        row({ displayName: "Near", headRating: 5, heartRating: 1, score: 3 }),
        { headRating: 4, heartRating: 2, score: 3 }
      ),
      1
    );
  });

  it("falls back to 1D score difference for mixed dimensions", () => {
    // 2D viewer, 1D friend.
    assertClose(
      computeRatingDifference(
        row({ displayName: "StarsFriend", ratingSystem: "stars_5", score: 2 }),
        { headRating: 5, heartRating: 5, score: 5 }
      ),
      3
    );

    // 1D viewer, 2D friend.
    assertClose(
      computeRatingDifference(
        row({
          displayName: "HeadHeartFriend",
          headRating: 5,
          heartRating: 1,
          ratingSystem: "head_heart",
          score: 3,
        }),
        { score: 4.5 }
      ),
      1.5
    );

    // Both 1D.
    assertClose(
      computeRatingDifference(
        row({ displayName: "ThumbsFriend", rating: 0, ratingSystem: "thumbs", score: 1 }),
        { score: 5 }
      ),
      4
    );
  });

  it("returns null when the viewer has not rated the title", () => {
    const friend = row({ displayName: "Friend", score: 4 });
    assert.equal(computeRatingDifference(friend, null), null);
    assert.equal(computeRatingDifference(friend, undefined), null);
    assert.equal(computeRatingDifference(friend, { score: null }), null);
    assert.equal(
      computeRatingDifference(friend, { headRating: 4, heartRating: 4, score: null }),
      null
    );
  });
});

describe("sortFriendsByRatingDifference", () => {
  it("sorts descending by rating difference (most different first)", () => {
    const viewer = { headRating: 1, heartRating: 5, score: 3 };
    const friends: FriendRatingRow[] = [
      row({ displayName: "Close", headRating: 1, heartRating: 4, score: 2.5 }),
      row({ displayName: "Opposite", headRating: 5, heartRating: 1, score: 3 }),
      row({ displayName: "Stars", ratingSystem: "stars_5", score: 5 }),
      row({ displayName: "Far", headRating: 5, heartRating: 5, score: 5 }),
    ];

    const sorted = sortFriendsByRatingDifference(friends, viewer);
    assert.deepEqual(
      sorted.map((friend) => friend.displayName),
      ["Opposite", "Far", "Stars", "Close"]
    );
  });

  it("breaks ties deterministically by displayName then username", () => {
    const viewer = { score: 3 };
    const friends: FriendRatingRow[] = [
      row({ displayName: "Zed", username: "zed", score: 1 }),
      row({ displayName: "Alice", username: "zebra", score: 1 }),
      row({ displayName: "Alice", username: "apple", score: 1 }),
      row({ displayName: "Mona", score: 1 }),
    ];

    const sorted = sortFriendsByRatingDifference(friends, viewer);
    assert.deepEqual(
      sorted.map((friend) => `${friend.displayName}:${friend.username ?? ""}`),
      ["Alice:apple", "Alice:zebra", "Mona:", "Zed:zed"]
    );
  });

  it("falls back to friend score descending then names when the viewer has not rated", () => {
    const friends: FriendRatingRow[] = [
      row({ displayName: "Zed", username: "zed", score: 3 }),
      row({ displayName: "Alice", username: "b", score: 4 }),
      row({ displayName: "Alice", username: "a", score: 4 }),
      row({ displayName: "Bob", username: "bob", score: 5 }),
    ];

    for (const viewer of [null, undefined, { score: null }]) {
      const sorted = sortFriendsByRatingDifference(friends, viewer);
      assert.deepEqual(
        sorted.map((friend) => `${friend.displayName}:${friend.username ?? ""}`),
        ["Bob:bob", "Alice:a", "Alice:b", "Zed:zed"]
      );
    }
  });

  it("returns a new sorted array and never mutates the input", () => {
    const viewer = { score: 3 };
    const first = row({ displayName: "A", score: 3 });
    const second = row({ displayName: "B", score: 1 });
    const friends = [first, second];
    const snapshot = [...friends];

    const sorted = sortFriendsByRatingDifference(friends, viewer);

    assert.notEqual(sorted, friends);
    assert.deepEqual(friends, snapshot);
    assert.equal(sorted[0], second);
    assert.equal(sorted[1], first);
  });
});
