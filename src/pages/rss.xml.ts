import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { publishedPosts } from "../lib/posts";
import { site } from "../site";
export async function GET(context: APIContext) {
  return rss({
    title: site.name,
    description: site.description,
    site: context.site!,
    items: (await publishedPosts()).map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.date,
      link: `/posts/${post.id}/`,
    })),
    customData: "<language>zh-CN</language>",
  });
}
