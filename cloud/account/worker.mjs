const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function firebaseConfig(request, env) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const apiKey = env.FIREBASE_WEB_API_KEY;
  if (typeof apiKey !== "string" || !/^AIza[\w-]{35}$/.test(apiKey)) {
    return Response.json({ error: "Sign-in configuration is unavailable." }, { status: 503, headers });
  }
  return Response.json({ apiKey }, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const secure = url.protocol === "https:";
    if (!secure && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      url.protocol = "https:";
      return Response.redirect(url, 308);
    }

    const result = url.pathname === "/firebase-config.json"
      ? firebaseConfig(request, env)
      : await env.ASSETS.fetch(request);
    if (!secure) return result;

    const response = new Response(result.body, result);
    response.headers.set("Strict-Transport-Security", "max-age=31536000");
    return response;
  },
};
