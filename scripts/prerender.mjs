import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const tmpBundlePath = path.join(rootDir, "node_modules", ".tmp", "prerender-pages.mjs");

const VIRTUAL_ENTRY = `
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import LandingPage from "./src/LandingPage.tsx";
import AboutPage from "./src/AboutPage.tsx";
import ImportGuidePage from "./src/ImportGuidePage.tsx";

const noop = () => {};

function PublicHeader({ route }) {
  return React.createElement(
    "header",
    { className: "header" },
    React.createElement(
      "div",
      { className: "header-inner" },
      React.createElement(
        "a",
        { href: "/", className: "logo" },
        React.createElement(
          "span",
          { className: "logo-icon" },
          React.createElement(
            "svg",
            { viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true" },
            React.createElement("path", {
              d: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
            })
          )
        ),
        React.createElement("span", null, "Head & Heart")
      ),
      React.createElement(
        "nav",
        { className: "header-actions", "aria-label": "Public navigation" },
        React.createElement(
          "a",
          {
            href: "/import",
            className: "header-nav-link" + (route === "/import" ? " active" : ""),
          },
          "Import"
        ),
        React.createElement(
          "a",
          {
            href: "/about",
            className: "header-nav-link" + (route === "/about" ? " active" : ""),
          },
          "About"
        ),
        React.createElement(
          "a",
          { href: "/#auth-card", className: "btn btn-primary btn-sm" },
          "Sign in"
        )
      )
    )
  );
}

function StaticAuthCard() {
  return React.createElement(
    "div",
    { className: "page-sheet w-full max-w-sm" },
    React.createElement("h2", { className: "text-2xl mb-4 text-center" }, "Sign in"),
    React.createElement(
      "div",
      { className: "flex flex-col gap-3" },
      React.createElement("input", {
        className: "input",
        type: "email",
        name: "email",
        placeholder: "Email",
        readOnly: true,
      }),
      React.createElement("input", {
        className: "input",
        type: "password",
        name: "password",
        placeholder: "Password",
        readOnly: true,
      }),
      React.createElement(
        "button",
        { type: "button", className: "btn btn-primary w-full" },
        "Sign in"
      )
    )
  );
}

function renderShell(route, body) {
  return renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(PublicHeader, { route }),
      React.createElement("main", { className: "app-main" }, body)
    )
  );
}

export function renderPages() {
  return [
    {
      route: "/",
      file: "index.html",
      html: renderShell(
        "/",
        React.createElement(LandingPage, {
          authCard: React.createElement(StaticAuthCard),
          onNavigate: noop,
          theme: "dark",
          onThemeToggle: noop,
        })
      ),
    },
    {
      route: "/about",
      file: "about/index.html",
      html: renderShell(
        "/about",
        React.createElement(AboutPage, {
          isAuthenticated: false,
          onNavigate: noop,
          theme: "dark",
          onThemeToggle: noop,
        })
      ),
    },
    {
      route: "/import",
      file: "import/index.html",
      html: renderShell(
        "/import",
        React.createElement(ImportGuidePage, {
          isAuthenticated: false,
          onNavigate: noop,
          onStartImport: noop,
          theme: "dark",
          onThemeToggle: noop,
        })
      ),
    },
  ];
}
`;

async function main() {
  await fs.mkdir(path.dirname(tmpBundlePath), { recursive: true });

  await build({
    stdin: {
      contents: VIRTUAL_ENTRY,
      resolveDir: rootDir,
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    packages: "external",
    outfile: tmpBundlePath,
  });

  try {
    const mod = await import(`${pathToFileURL(tmpBundlePath).href}?t=${Date.now()}`);
    const pages = mod.renderPages();

    for (const page of pages) {
      const targetPath = path.join(distDir, page.file);
      const rawHtml = await fs.readFile(targetPath, "utf8");
      const marker = '<div id="root"></div>';

      if (!rawHtml.includes(marker)) {
        throw new Error(`Expected ${marker} in ${page.file}`);
      }
      if (!page.html.includes("<h1")) {
        throw new Error(`Prerendered markup for ${page.route} is missing an <h1> heading`);
      }

      const nextHtml = rawHtml.replace(marker, () => `<div id="root">${page.html}</div>`);
      await fs.writeFile(targetPath, nextHtml, "utf8");
      console.log(`Prerendered ${page.route} -> dist/${page.file} (${page.html.length} bytes)`);
    }
  } finally {
    await fs.rm(tmpBundlePath, { force: true });
  }
}

main().catch((err) => {
  console.error("Prerender failed:", err);
  process.exit(1);
});
