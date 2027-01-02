import { createRemoteJWKSet, jwtVerify } from "jose";
import {
  loadBoard,
  reconcile,
  snapshot,
  change,
  publish,
  cacheSnapshot,
  LinearFailure,
  Invalid,
  Conflict,
} from "./linear.mjs";

const editor = "https://edit.ancalmer.com";
const reader = "https://plan-data.ancalmer.com";
const keys = new Map();
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};
const fail = (status) => new Response(null, { status, headers });

export async function authorized(req, env, bot, verifyKey) {
  const jwt = req.headers.get("Cf-Access-Jwt-Assertion"),
    issuer = env.ACCESS_ISSUER;
  if (
    !jwt ||
    !env.ACCESS_AUD ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
  )
    return false;
  try {
    if (!keys.has(issuer))
      keys.set(
        issuer,
        createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer)),
      );
    const { payload } = await jwtVerify(jwt, verifyKey ?? keys.get(issuer), {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat"],
    });
    if (bot)
      return Boolean(
        env.BOT_CLIENT_ID && payload.common_name === env.BOT_CLIENT_ID,
      );
    return Boolean(
      !payload.common_name &&
      env.OWNER_EMAIL &&
      typeof payload.email === "string" &&
      payload.email.toLowerCase() === env.OWNER_EMAIL.toLowerCase(),
    );
  } catch {
    return false;
  }
}

const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>编辑计划 · Ancalmer</title>
<link rel="stylesheet" href="/board.css"><script defer src="/board.js"></script></head>
<body class="plan-editor"><main><header><a href="https://ancalmer.com/plan/">← 返回公开计划</a><strong>编辑模式</strong></header>
<section id="plan" class="dashboard" data-edit><h1>编辑计划</h1><p>正在读取 Linear…</p></section></main></body></html>`;

async function editorPage(env) {
  if (!env.ASSETS) return page;
  const response = await env.ASSETS.fetch(new Request(editor + "/lessons/"));
  if (!response.ok) throw new Error("Missing lessons");
  const html = await response.text();
  const templates = html.match(/<template\b[\s\S]*?<\/template>/g);
  if (!templates?.length) throw new Error("Missing templates");
  const content = templates
    .join("")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/g, "")
    .replaceAll('href="/plan/', 'href="https://ancalmer.com/plan/');
  return page.replace("</main>", () => content + "</main>");
}
function diagnostic(error) {
  return error instanceof LinearFailure
    ? { code: error.code, status: error.status, line: error.line }
    : { code: "INTERNAL" };
}

export async function refresh(env, call) {
  try {
    await publish(env, call);
  } catch (error) {
    const info = diagnostic(error);
    // Operator-only, short-lived, never exposed by /board.json.
    await env.SNAPSHOTS.put(
      "last-failure",
      JSON.stringify({ ...info, at: new Date().toISOString() }),
      { expirationTtl: 1800 },
    );
    throw new Error("Plan sync failed: " + info.code);
  }
}

export async function handle(req, env, ctx, { verifyKey, call } = {}) {
  const { origin, pathname } = new URL(req.url);
  try {
    if (origin === reader) {
      if (pathname !== "/board.json") return fail(404);
      if (req.method !== "GET") return fail(405);
      const json = await env.SNAPSHOTS.get("current");
      return new Response(json, {
        status: json ? 200 : 503,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": json ? "public, max-age=60" : "no-store",
          "Access-Control-Allow-Origin":
            req.headers.get("Origin") === "null"
              ? "null"
              : "https://ancalmer.com",
          Vary: "Origin",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (origin !== editor) return fail(404);
    const bot = pathname === "/bot";
    if (!(await authorized(req, env, bot, verifyKey))) return fail(403);
    if (req.method === "GET" && !bot) {
      if (pathname === "/")
        return new Response(await editorPage(env), {
          headers: {
            ...headers,
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          },
        });
      if (["/board.css", "/board.js"].includes(pathname))
        return env.ASSETS.fetch(req);
    }
    if (!bot && pathname !== "/api") return fail(404);
    if (req.method === "GET") {
      const data = snapshot(await loadBoard(env, call), { bot });
      // Warm an empty public cache on first owner login without another API call.
      if (!bot)
        ctx.waitUntil(
          (async () => {
            if (!(await env.SNAPSHOTS.get("current")))
              await cacheSnapshot(env, data);
          })().catch(() =>
            console.warn("Snapshot deferred to scheduled refresh"),
          ),
        );
      return Response.json(data, { headers });
    }
    if (req.method !== "POST") return fail(405);
    if (!bot && req.headers.get("Origin") !== editor) return fail(403);
    if (
      req.headers.get("Content-Type")?.split(";")[0].trim() !==
      "application/json"
    )
      return fail(415);
    const length = Number(req.headers.get("Content-Length"));
    if (!length || length > 4096) return fail(413);
    let body;
    try {
      body = await req.json();
    } catch {
      return fail(400);
    }
    const key = await change(env, body, bot, call);
    // A publication failure must not encourage a duplicate Linear mutation.
    ctx.waitUntil(
      refresh(env, call).catch(() =>
        console.warn("Snapshot deferred to scheduled refresh"),
      ),
    );
    return Response.json({ key }, { headers });
  } catch (e) {
    if (e instanceof LinearFailure)
      return Response.json(diagnostic(e), { status: 502, headers });
    return fail(e instanceof Invalid ? 400 : e instanceof Conflict ? 409 : 502);
  }
}

export default {
  fetch: (req, env, ctx) => handle(req, env, ctx),
  scheduled: (event, env, ctx) =>
    ctx.waitUntil(
      (async () => {
        try {
          if (new Date(event.scheduledTime).getUTCMinutes() === 0)
            await reconcile(env);
        } finally {
          await refresh(env);
        }
      })(),
    ),
};
