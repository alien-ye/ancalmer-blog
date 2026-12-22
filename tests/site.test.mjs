import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, access } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) =>
        entry.isDirectory()
          ? files(path.join(dir, entry.name))
          : path.join(dir, entry.name),
      ),
    )
  ).flat();
}

test("published routes have canonical URLs and accessible navigation", async () => {
  for (const route of [
    "index.html",
    "posts/index.html",
    "about/index.html",
    "posts/welcome/index.html",
    "finance/index.html",
    "fitness/index.html",
  ]) {
    const html = await readFile(path.join(root, route), "utf8");
    assert.match(html, /lang="zh-CN"/);
    assert.match(html, /rel="canonical" href="https:\/\/ancalmer\.com\//);
    assert.match(html, /href="#main"/);
    assert.match(html, /aria-label="主导航"/);
  }
});

test("every internal page link and local asset resolves in the production build", async () => {
  for (const file of (await files(root)).filter((file) =>
    file.endsWith(".html"),
  )) {
    const html = await readFile(file, "utf8");
    for (const match of html.matchAll(
      /(?:href|src)="(\/[^"#?]*)(?:[?#][^"]*)?"/g,
    )) {
      if (match[1].startsWith("//")) continue;
      const urlPath = decodeURIComponent(match[1]);
      const target = path.join(
        root,
        urlPath.endsWith("/") ? `${urlPath}index.html` : urlPath,
      );
      await assert.doesNotReject(
        access(target),
        `${path.relative(root, file)} has a broken link: ${urlPath}`,
      );
    }
  }
});

test("draft content is excluded from routes, listings and sitemap", async () => {
  const output = await files(root);
  assert.equal(
    output.some((file) => file.includes("my-first-note")),
    false,
  );
  for (const file of output.filter((file) => /\.(html|xml)$/.test(file))) {
    const content = await readFile(file, "utf8");
    assert.doesNotMatch(content, /我的第一篇笔记|my-first-note/);
  }
});

test("sitemap is retained without RSS or GitHub profile links", async () => {
  const xml = await readFile(path.join(root, "sitemap.xml"), "utf8");
  assert.ok(xml.includes("https://ancalmer.com/posts/welcome/"));
  assert.ok(xml.includes("https://ancalmer.com/finance/"));
  assert.ok(xml.includes("https://ancalmer.com/fitness/"));
  assert.ok(!xml.includes("localhost"));
  await assert.rejects(access(path.join(root, "rss.xml")), { code: "ENOENT" });
  for (const file of (await files(root)).filter((file) =>
    file.endsWith(".html"),
  )) {
    const html = await readFile(file, "utf8");
    assert.doesNotMatch(html, /application\/rss\+xml|href="\/rss\.xml"/);
    assert.doesNotMatch(html, /href="https:\/\/github\.com\/alien-ye\/?"/);
  }
});

test("fitness has a navigation entry and preserves legacy running links", async () => {
  const home = await readFile(path.join(root, "index.html"), "utf8");
  const old = await readFile(path.join(root, "running/index.html"), "utf8");
  assert.match(home, /href="\/fitness\/"[^>]*>\s*健身/);
  assert.ok(old.includes("/fitness/") && old.includes("location.search"));
});
