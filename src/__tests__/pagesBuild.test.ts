/* eslint-disable @typescript-eslint/no-floating-promises */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getPagesBuildPlan } from "../../scripts/pages-build.mjs";

describe("Cloudflare Pages + Convex build plan (scripts/pages-build.mjs)", () => {
  it("deploys Convex and builds frontend when a production CONVEX_DEPLOY_KEY is set in production", () => {
    const plan = getPagesBuildPlan({
      CONVEX_DEPLOY_KEY: "prod:tough-grouse-792|test-token",
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "main",
    });

    assert.equal(plan.mode, "deploy");
    assert.equal(plan.command, "npx");
    assert.deepEqual(plan.args, ["convex", "deploy", "--cmd", "npm run build"]);
    assert.equal(plan.message.includes("test-token"), false);
  });

  it("errors loudly when a dev deploy key is used for the production branch", () => {
    const plan = getPagesBuildPlan({
      CONVEX_DEPLOY_KEY: "dev:admired-bandicoot-352|test-token",
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "main",
    });

    assert.equal(plan.mode, "error");
    assert.equal(plan.command, null);
    assert.deepEqual(plan.args, []);
    assert.match(plan.message, /Production Deploy Key/);
    assert.match(plan.message, /prod:/);
    assert.equal(plan.message.includes("test-token"), false);
  });

  it("deploys Convex and builds frontend when CONVEX_DEPLOY_KEY is set in a preview branch", () => {
    const plan = getPagesBuildPlan({
      CONVEX_DEPLOY_KEY: "  preview:team:project|test-token  ",
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "feat/foo",
    });

    assert.equal(plan.mode, "deploy");
    assert.equal(plan.command, "npx");
    assert.deepEqual(plan.args, ["convex", "deploy", "--cmd", "npm run build"]);
    assert.equal(plan.message.includes("test-token"), false);
  });

  it("deploys Convex when CONVEX_DEPLOY_KEY is set locally", () => {
    const plan = getPagesBuildPlan({ CONVEX_DEPLOY_KEY: "local-key" });

    assert.equal(plan.mode, "deploy");
    assert.deepEqual(plan.args, ["convex", "deploy", "--cmd", "npm run build"]);
  });

  it("errors loudly on the production branch when CONVEX_DEPLOY_KEY is missing", () => {
    const plan = getPagesBuildPlan({
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "main",
    });

    assert.equal(plan.mode, "error");
    assert.equal(plan.command, null);
    assert.deepEqual(plan.args, []);
    assert.match(plan.message, /CONVEX_DEPLOY_KEY/);
    assert.match(plan.message, /Cloudflare Pages/);
    assert.match(plan.message, /Production/);
    assert.match(plan.message, /Convex dashboard/);
  });

  it("errors loudly on the production branch when CONVEX_DEPLOY_KEY is whitespace only", () => {
    const plan = getPagesBuildPlan({
      CONVEX_DEPLOY_KEY: "   \t  ",
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "main",
    });

    assert.equal(plan.mode, "error");
    assert.equal(plan.command, null);
  });

  it("builds frontend only for Cloudflare Pages preview branches without a deploy key", () => {
    const plan = getPagesBuildPlan({
      CF_PAGES: "1",
      CF_PAGES_BRANCH: "feat/foo",
    });

    assert.equal(plan.mode, "build");
    assert.equal(plan.command, "npm");
    assert.deepEqual(plan.args, ["run", "build"]);
    assert.match(plan.message, /CONVEX_DEPLOY_KEY/);
    assert.match(plan.message, /skipping `npx convex deploy`/);
    assert.match(plan.message, /preview/);
  });

  it("builds frontend only for local builds without CF_PAGES or CONVEX_DEPLOY_KEY", () => {
    const plan = getPagesBuildPlan({});

    assert.equal(plan.mode, "build");
    assert.equal(plan.command, "npm");
    assert.deepEqual(plan.args, ["run", "build"]);
    assert.match(plan.message, /CONVEX_DEPLOY_KEY/);
    assert.match(plan.message, /skipping `npx convex deploy`/);
  });
});
