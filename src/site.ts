export const site = {
  name: "Ancalmer",
  author: "Josh Ye",
  description: "慢一点，想清楚，写下来。Josh Ye 的个人博客。",
  github: "https://github.com/alien-ye",
  // Enable after Cloudflare routing has been verified with a real test email.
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
