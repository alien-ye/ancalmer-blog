import { getCollection } from "astro:content";

export async function publishedPosts() {
  const now = new Date();
  const posts = await getCollection(
    "posts",
    ({ data }) => !data.draft && data.date <= now,
  );
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}
