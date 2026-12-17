import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { useOptionalQuery } from "../useOptionalQuery";

const query = makeFunctionReference<"query", { id: string }, string>("test:detail");

function renderQuery(result: string | Error | undefined, skip = false, changeArgs = false) {
  const watchedIds: string[] = [];
  const client = {
    watchQuery: (_query: unknown, args: { id: string }) => {
      watchedIds.push(args.id);
      return {
        localQueryResult: () => {
          if (result instanceof Error) throw result;
          return result;
        },
      };
    },
  } as unknown as ConvexReactClient;

  function Entry() {
    const [render, setRender] = useState(0);
    // Allocate fresh arguments on every render, just like the modal.
    const { data, error } = useOptionalQuery(query, skip ? "skip" : {
      id: changeArgs && render > 0 ? "second" : "first",
    });
    if (render < 2) setRender(render + 1);
    return createElement("p", null, error?.message ?? data ?? "loading");
  }

  return {
    html: renderToString(createElement(ConvexProvider, { client }, createElement(Entry))),
    watchedIds,
  };
}

void test("optional queries settle across rerenders with Convex's real subscription hooks", () => {
  assert.equal(renderQuery("entry details").html, "<p>entry details</p>");
  assert.equal(renderQuery(undefined).html, "<p>loading</p>");
  assert.equal(renderQuery(new Error("unavailable")).html, "<p>unavailable</p>");
});

void test("skipped optional queries stay stable without watching a query", () => {
  const result = renderQuery("unused", true);
  assert.equal(result.html, "<p>loading</p>");
  assert.deepEqual(result.watchedIds, []);
});

void test("optional queries update their subscription when argument values change", () => {
  const result = renderQuery("entry details", false, true);
  assert.equal(result.html, "<p>entry details</p>");
  assert.ok(result.watchedIds.includes("first"));
  assert.ok(result.watchedIds.includes("second"));
});
