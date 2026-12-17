import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PRODUCTION_DEPLOY_ERROR =
  "CONVEX_DEPLOY_KEY is missing in the Cloudflare Pages production build. " +
  "Set CONVEX_DEPLOY_KEY in Cloudflare Pages -> Settings -> Environment variables -> Production " +
  "(generate a Production Deploy Key in the Convex dashboard under Production deployment -> Settings -> Deploy Key) " +
  "so production never deploys the frontend without deploying Convex.";

const WRONG_PRODUCTION_KEY_ERROR =
  "CONVEX_DEPLOY_KEY in the Cloudflare Pages production build is not a Production Deploy Key. " +
  "Production builds require a key beginning with `prod:` for the production Convex deployment; " +
  "a dev, preview, or project key would deploy the wrong backend (or set VITE_CONVEX_URL to the wrong deployment). " +
  "Generate a Production Deploy Key in the Convex dashboard under the Production deployment -> Settings -> Deploy Key " +
  "and replace CONVEX_DEPLOY_KEY in Cloudflare Pages -> Settings -> Environment variables -> Production.";

/**
 * Decide what `scripts/pages-build.mjs` should do for a Cloudflare Pages or local build.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function getPagesBuildPlan(env = process.env) {
  const deployKey = typeof env.CONVEX_DEPLOY_KEY === "string" ? env.CONVEX_DEPLOY_KEY.trim() : "";
  const isProductionBuild = env.CF_PAGES === "1" && env.CF_PAGES_BRANCH === "main";

  if (isProductionBuild) {
    if (!deployKey) {
      return {
        mode: "error",
        command: null,
        args: [],
        message: PRODUCTION_DEPLOY_ERROR,
      };
    }
    if (!deployKey.startsWith("prod:")) {
      return {
        mode: "error",
        command: null,
        args: [],
        message: WRONG_PRODUCTION_KEY_ERROR,
      };
    }
  }

  if (deployKey) {
    return {
      mode: "deploy",
      command: "npx",
      args: ["convex", "deploy", "--cmd", "npm run build"],
      message:
        'CONVEX_DEPLOY_KEY is set; deploying Convex and building the frontend with `npx convex deploy --cmd "npm run build"`.',
    };
  }

  if (env.CF_PAGES === "1") {
    return {
      mode: "build",
      command: "npm",
      args: ["run", "build"],
      message:
        "CONVEX_DEPLOY_KEY is unset; skipping `npx convex deploy` for this Cloudflare Pages preview build and running `npm run build`.",
    };
  }

  return {
    mode: "build",
    command: "npm",
    args: ["run", "build"],
    message: "CONVEX_DEPLOY_KEY is unset; skipping `npx convex deploy` and running `npm run build`.",
  };
}

/**
 * @param {Record<string, string | undefined>} [env]
 * @param {typeof spawnSync} [spawn]
 */
export function runPagesBuild(env = process.env, spawn = spawnSync) {
  const plan = getPagesBuildPlan(env);

  if (plan.mode === "error") {
    console.error(plan.message);
    return 1;
  }

  console.log(plan.message);
  const result = spawn(plan.command, plan.args, { stdio: "inherit", env });

  if (result.error) {
    console.error(result.error.message);
    return 1;
  }

  if (result.signal) {
    console.error(`Build command terminated by signal ${result.signal}`);
    return 1;
  }

  return result.status ?? 1;
}

const entryPath = typeof process.argv[1] === "string" ? path.resolve(process.argv[1]) : "";
const isEntrypoint =
  path.basename(entryPath) === "pages-build.mjs" &&
  import.meta.url === pathToFileURL(entryPath).href;

if (isEntrypoint) {
  process.exitCode = runPagesBuild(process.env);
}
