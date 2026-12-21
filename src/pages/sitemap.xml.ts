import type { APIContext } from "astro";
import { publishedPosts } from "../lib/posts";
export async function GET({ site }: APIContext) {
  const paths = [
    "/",
    "/about/",
    "/posts/",
    "/finance/",
    "/plan/",
    "/running/",
    ...(await publishedPosts()).map((post) => `/posts/${post.id}/`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((path) => `<url><loc>${new URL(path, site).href}</loc></url>`).join("")}</urlset>`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
