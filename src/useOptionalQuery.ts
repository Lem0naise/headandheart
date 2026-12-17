import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { getFunctionName, type FunctionArgs, type FunctionReference, type FunctionReturnType } from "convex/server";
import { convexToJson } from "convex/values";

/** Keep optional query failures local without changing the subscription every render. */
export function useOptionalQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip"
) {
  const skip = args === "skip";
  const queryName = getFunctionName(query);
  const argsKey = JSON.stringify(convexToJson(skip ? {} : args));
  const queries = useMemo<RequestForQueries>(
    () => args === "skip" ? ({} as RequestForQueries) : { result: { query, args } },
    // Match Convex's useQuery: compare arguments by value, rather than object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [argsKey, queryName, skip]
  );
  const result = useQueries(queries).result as FunctionReturnType<Query> | Error | undefined;
  return {
    data: result instanceof Error ? undefined : result,
    error: result instanceof Error ? result : null,
  };
}
