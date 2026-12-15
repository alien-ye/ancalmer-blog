export class GitHubError extends Error {
  constructor(status, message) {
    super(`GitHub API ${status}: ${message}`);
    this.status = status;
  }
}

export function githubApi({
  repository = process.env.GITHUB_REPOSITORY || "alien-ye/ancalmer-blog",
  token = process.env.GITHUB_TOKEN,
  fetcher = fetch,
} = {}) {
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository))
    throw new Error("Invalid repository name");
  return async (path, { method = "GET", body, allow404 = false } = {}) => {
    if (!path.startsWith("/"))
      throw new Error("GitHub API paths must be repository-relative");
    const response = await fetcher(
      `https://api.github.com/repos/${repository}${path}`,
      {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "ancalmer-finance",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (allow404 && response.status === 404) return null;
    if (!response.ok) {
      let message = response.statusText;
      try {
        message = (await response.json()).message || message;
      } catch {
        /* Keep the status message. */
      }
      throw new GitHubError(response.status, String(message).slice(0, 300));
    }
    return response.status === 204 ? null : response.json();
  };
}
