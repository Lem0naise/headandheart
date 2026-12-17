import { generateKeyPairSync } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { convexTest } from "convex-test";
import { strToU8, zipSync } from "fflate";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { parseLetterboxdZip } from "../importers";

function setup() {
  return convexTest(schema, {
    "./_generated/api.js": () => import("../../convex/_generated/api"),
    "./auth.ts": () => import("../../convex/auth"),
    "./users.ts": () => import("../../convex/users"),
  });
}

void test("password recovery uses a single-use code and replaces the password", async (context) => {
  const env = { ...process.env };
  context.after(() => {
    process.env = env;
  });
  process.env.RESEND_API_KEY = "test-only";
  process.env.AUTH_EMAIL_FROM = "sender@example.org";
  process.env.SITE_URL = "https://example.org";
  process.env.CONVEX_SITE_URL = "https://example.org";
  process.env.JWT_PRIVATE_KEY = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  })
    .privateKey.export({
      type: "pkcs8",
      format: "pem",
    })
    .toString();
  let code = "";
  context.mock.method(
    globalThis,
    "fetch",
    async (url: string, opts: RequestInit) => {
      assert.equal(url, "https://api.resend.com/emails");
      const message = JSON.parse(opts.body as string) as {
        text: string;
        to: string[];
      };
      assert.deepEqual(message.to, ["reader@example.org"]);
      code = message.text.split("\n\n")[1];
      return new Response("{}");
    },
  );
  const t = setup();
  const signIn = (flow: string, params: Record<string, string>) =>
    t.action(api.auth.signIn, {
      provider: "password",
      params: { email: "reader@example.org", flow, ...params },
    });
  const password = "test-password";
  const newPassword = "another-password";
  await signIn("signUp", {
    username: "reader42",
    displayName: "Reader",
    password,
  });
  await signIn("reset", {});
  assert.equal(code.length, 32);
  await signIn("reset-verification", { newPassword, code });
  await assert.rejects(signIn("reset-verification", { newPassword, code }));
  await assert.rejects(signIn("signIn", { password }));
  await signIn("signIn", { password: newPassword });
});

void test("signup creates settings atomically and rejects a competing username", async () => {
  const t = setup();
  const register = (email: string) =>
    t.mutation(internal.auth.store, {
      args: {
        type: "createAccountFromCredentials",
        provider: "password",
        account: { id: email, secret: "Local-only-test" },
        profile: {
          email,
          username: "Reader42",
          displayName: "Reader",
          ratingSystem: "stars_5",
        },
      },
    });
  await register("reader@example.com");
  await assert.rejects(register("second@example.com"), /Username unavailable/);
  const { users, settings } = await t.run(async (ctx) => ({
    users: await ctx.db.query("users").collect(),
    settings: await ctx.db.query("userSettings").collect(),
  }));
  assert.equal(users.length, 1);
  assert.equal(settings.length, 1);
  assert.equal(settings[0].userId, users[0]._id);
  assert.equal(settings[0].username, "reader42");
  assert.equal(settings[0].ratingSystem, "stars_5");
});

void test("avatars cannot be attached by another account", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const t = setup();
  const [a, b] = await t.run(async (ctx) => [
    await ctx.db.insert("users", {}),
    await ctx.db.insert("users", {}),
  ]);
  const owner = t.withIdentity({ subject: a });
  const other = t.withIdentity({ subject: b });
  const bytes = new Uint8Array([255, 216, 255, 217]).buffer;
  await assert.rejects(t.action(api.users.uploadAvatar, { bytes }));
  await assert.rejects(
    owner.action(api.users.uploadAvatar, { bytes: new Uint8Array([1]).buffer }),
  );
  const avatarStorageId = await owner.action(api.users.uploadAvatar, { bytes });
  const profile = {
    username: "reader42",
    displayName: "Reader",
    avatarStorageId,
  };
  await assert.rejects(
    other.mutation(api.users.updateUserProfile, profile),
    /new profile photo/,
  );
  await owner.mutation(api.users.updateUserProfile, profile);
  await owner.mutation(api.users.updateUserProfile, {
    displayName: "Reader",
    clearAvatar: true,
  });
  assert.equal(await t.run((ctx) => ctx.storage.getUrl(avatarStorageId)), null);
});

void test("both profile routes keep tags private until shared", async () => {
  const t = setup();
  const [a, b] = await t.run(async (ctx) => [
    await ctx.db.insert("users", {}),
    await ctx.db.insert("users", {}),
  ]);
  const owner = t.withIdentity({ subject: a });
  const viewer = t.withIdentity({ subject: b });
  const username = "reader42";
  await owner.mutation(api.users.updateUserProfile, {
    username,
    displayName: "Reader",
    profilePrivacy: "public",
  });
  await t.run((ctx) =>
    ctx.db.insert("mediaEntries", {
      userId: a,
      title: "Book",
      type: "book",
      dateWatched: 1,
      tags: ["secret"],
    }),
  );
  for (const shareTags of [false, true]) {
    if (shareTags)
      await owner.mutation(api.users.updateUserProfile, {
        displayName: "Reader",
        shareTags,
      });
    const byId = await viewer.query(api.users.getPublicProfile, {
      targetUserId: a,
    });
    const byName = await t.query(api.users.getProfileByUsername, { username });
    assert.ok(byName.found);
    assert.deepEqual(
      byName.library[0].tags,
      shareTags ? ["secret"] : undefined,
    );
    assert.deepEqual(byId?.library, byName.library);
  }
});

void test("ZIP reader selects supported files and limits archive size and count", () => {
  const zip = zipSync({
    "export/watched.csv": strToU8(
      "Date,Name,Year,Letterboxd URI\n2025-01-01,Arrival,2016,https://boxd.it/1",
    ),
    "lists/watched.csv": strToU8("invalid"),
  });
  assert.equal(parseLetterboxdZip(zip).rows[0].title, "Arrival");
  assert.throws(
    () => parseLetterboxdZip(new Uint8Array(21 * 1024 * 1024)),
    /20 MB/,
  );
  assert.throws(
    () =>
      parseLetterboxdZip(
        zipSync(
          Object.fromEntries(
            Array.from({ length: 2001 }, (_, i) => [
              String(i),
              new Uint8Array(),
            ]),
          ),
        ),
      ),
    /Too many/,
  );
});
