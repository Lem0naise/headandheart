import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import {
  anyApi,
  getFunctionName,
  makeFunctionReference,
  type FunctionReference,
} from "convex/server";
import { useOptionalQuery } from "../useOptionalQuery";

const query = makeFunctionReference<"query", { id: string }, string>("test:detail");
type DetailQuery = FunctionReference<"query", "public", { id: string }, string>;

interface WatchedQuery {
  name: string;
  args: { id: string };
}

function makeClient(result: string | Error | undefined) {
  const watched: WatchedQuery[] = [];
  const client = {
    watchQuery: (watchedQuery: unknown, args: { id: string }) => {
      watched.push({ name: getFunctionName(watchedQuery as never), args });
      return {
        localQueryResult: () => {
          if (result instanceof Error) throw result;
          return result;
        },
      };
    },
  } as unknown as ConvexReactClient;
  return { client, watched };
}

function renderQuery(result: string | Error | undefined, skip = false, changeArgs = false) {
  const { client, watched } = makeClient(result);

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
    watched,
  };
}

void test("optional queries settle across rerenders with Convex's real subscription hooks", () => {
  assert.equal(renderQuery("entry details").html, "<p>entry details</p>");
  assert.equal(renderQuery(undefined).html, "<p>loading</p>");
  assert.equal(renderQuery(new Error("unavailable")).html, "<p>unavailable</p>");
});

void test("optional queries capture errors in error while keeping data undefined", () => {
  const { client, watched } = makeClient(new Error("unavailable"));

  function Entry() {
    const { data, error } = useOptionalQuery(query, { id: "first" });
    return createElement(
      "output",
      null,
      `${data === undefined ? "no-data" : "has-data"}/${error?.message ?? "no-error"}`
    );
  }

  const html = renderToString(createElement(ConvexProvider, { client }, createElement(Entry)));
  assert.equal(html, "<output>no-data/unavailable</output>");
  assert.equal(watched.length, 1);

  function SuccessEntry() {
    const { data, error } = useOptionalQuery(query, { id: "first" });
    return createElement(
      "output",
      null,
      `${data ?? "no-data"}/${error === null ? "no-error" : "has-error"}`
    );
  }

  const success = makeClient("entry details");
  const successHtml = renderToString(
    createElement(ConvexProvider, { client: success.client }, createElement(SuccessEntry))
  );
  assert.equal(successHtml, "<output>entry details/no-error</output>");
});

void test("skipped optional queries stay stable without watching a query", () => {
  const result = renderQuery("unused", true);
  assert.equal(result.html, "<p>loading</p>");
  assert.deepEqual(result.watched, []);
});

void test("optional queries keep a stable subscription across rerenders with fresh Proxy references and equal args", () => {
  const { client, watched } = makeClient("entry details");

  function Entry() {
    const [render, setRender] = useState(0);
    // Each access to `anyApi.*` returns a fresh Proxy object identity at runtime.
    const freshQuery = anyApi.test.detail as DetailQuery;
    // Fresh arguments object with identical values on every render.
    const { data, error } = useOptionalQuery(freshQuery, { id: "first" });
    if (render < 3) setRender(render + 1);
    return createElement("p", null, error?.message ?? data ?? "loading");
  }

  const html = renderToString(createElement(ConvexProvider, { client }, createElement(Entry)));
  assert.equal(html, "<p>entry details</p>");
  assert.equal(watched.length, 1);
  assert.equal(watched[0].name, "test:detail");
  assert.deepEqual(watched[0].args, { id: "first" });
});

void test("optional queries update their subscription when argument values change", () => {
  const result = renderQuery("entry details", false, true);
  assert.equal(result.html, "<p>entry details</p>");
  assert.deepEqual(
    result.watched.map((watched) => watched.args.id),
    ["first", "second"]
  );
});

void test("optional queries update their subscription when the query function name changes", () => {
  const { client, watched } = makeClient("entry details");

  function Entry() {
    const [render, setRender] = useState(0);
    const currentQuery = (
      render === 0 ? anyApi.test.first : anyApi.test.second
    ) as DetailQuery;
    const { data, error } = useOptionalQuery(currentQuery, { id: "same" });
    if (render < 3) setRender(render + 1);
    return createElement("p", null, error?.message ?? data ?? "loading");
  }

  const html = renderToString(createElement(ConvexProvider, { client }, createElement(Entry)));
  assert.equal(html, "<p>entry details</p>");
  assert.deepEqual(
    watched.map((watched) => watched.name),
    ["test:first", "test:second"]
  );
});
