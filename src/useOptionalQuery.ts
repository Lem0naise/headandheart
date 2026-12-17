import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import {
  getFunctionName,
  makeFunctionReference,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";
import { convexToJson } from "convex/values";

/** Keep optional query failures local without changing the subscription every render. */
export function useOptionalQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip"
) {
  const skip = args === "skip";
  const queryName = getFunctionName(query);
  const argsKey = skip ? "" : JSON.stringify(convexToJson(args));
  const queries = useMemo<RequestForQueries>(
    () =>
      skip
        ? ({} as RequestForQueries)
        : {
            result: {
              // Convex's `anyApi` Proxy returns a fresh object identity on every property
              // access (`api.users.getFriendsWhoRated !== api.users.getFriendsWhoRated`),
              // so the raw `query` reference can never be used as a stable dependency.
              // Rebuilding a canonical reference from the stable function name keeps the
              // memoized request stable across renders and still updates when the query
              // function itself changes.
              query: makeFunctionReference<"query">(queryName),
              args,
            },
          },
    // Match Convex's useQuery: compare arguments and query names by value rather than
    // object identity. `argsKey` serializes every arg value via `convexToJson`, so
    // recomputing whenever it changes captures the latest `args` object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [argsKey, queryName, skip]
  );
  const result = useQueries(queries).result as FunctionReturnType<Query> | Error | undefined;
  return {
    data: result instanceof Error ? undefined : result,
    error: result instanceof Error ? result : null,
  };
}
