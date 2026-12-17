import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";
import { Email } from "@convex-dev/auth/providers/Email";
import { query, type MutationCtx } from "./_generated/server";
import { validateUsername } from "./users";

function textField(value: unknown, fallback = "") {
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new Error("Invalid profile field");
  return value;
}

const reset =
  process.env.RESEND_API_KEY &&
  process.env.AUTH_EMAIL_FROM &&
  process.env.SITE_URL
    ? Email({
        id: "password-recovery",
        maxAge: 600,
        async generateVerificationToken() {
          return crypto.randomUUID().replace(/-/g, "");
        },
        async sendVerificationRequest({ identifier, token }) {
          const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: process.env.AUTH_EMAIL_FROM,
              to: [identifier],
              subject: "Reset your Head & Heart password",
              text: `Paste this code into Head & Heart within 10 minutes to reset your password:\n\n${token}\n\nIf you didn't request this, ignore this email.`,
            }),
          });
          if (!response.ok) throw new Error("Could not send recovery email");
        },
      })
    : undefined;

export const recoveryEnabled = query({
  args: {},
  handler: () => Boolean(reset),
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      reset,
      profile(params): Record<string, string> & { email: string } {
        if (
          typeof params.email !== "string" ||
          !/^[^\s@,]+@[^\s@,]+$/.test(params.email)
        )
          throw new Error("Invalid email");
        const { email, username, displayName, bio, ratingSystem } = params;
        return params.flow === "signUp"
          ? {
              email,
              username: textField(username),
              displayName: textField(displayName),
              bio: textField(bio),
              ratingSystem: textField(ratingSystem, "head_heart"),
            }
          : { email };
      },
    }),
  ],
  callbacks: {
    async createOrUpdateUser(ctx, { existingUserId, type, profile }) {
      if (existingUserId) return existingUserId;
      if (type !== "credentials" || !profile.email)
        throw new Error("Sign up with a password first");
      const username = validateUsername(textField(profile.username));
      const displayName = textField(profile.displayName).trim();
      const bio = textField(profile.bio).trim();
      if (!displayName || displayName.length > 80 || bio.length > 500)
        throw new Error("Invalid profile");
      const ratingSystem = textField(profile.ratingSystem, "head_heart");
      if (!["head_heart", "stars_5", "thumbs", "none"].includes(ratingSystem))
        throw new Error("Invalid rating system");
      const taken = await (ctx as MutationCtx).db
        .query("userSettings")
        .withIndex("by_username", (q) => q.eq("username", username))
        .first();
      if (taken) throw new Error("Username unavailable");
      const userId = await ctx.db.insert("users", { email: profile.email });
      await ctx.db.insert("userSettings", {
        userId,
        username,
        displayName,
        bio: bio || undefined,
        ratingSystem,
      });
      return userId;
    },
  },
});
