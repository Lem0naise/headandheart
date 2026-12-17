import type { spawnSync } from "node:child_process";

export interface PagesBuildPlan {
  mode: "deploy" | "build" | "error";
  command: string | null;
  args: string[];
  message: string;
}

export function getPagesBuildPlan(
  env?: Record<string, string | undefined>
): PagesBuildPlan;

export function runPagesBuild(
  env?: Record<string, string | undefined>,
  spawn?: typeof spawnSync
): number;
