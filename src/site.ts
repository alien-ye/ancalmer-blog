export const site = {
  name: "Ancalmer",
  author: "Josh Ye",
  description: "慢一点，想清楚，写下来。Josh Ye 的个人博客。",
  // Keep the contact email hidden on public pages.
  email: "",
};

export function formatDate(date: Date) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Singapore",
  }).format(date);
}
