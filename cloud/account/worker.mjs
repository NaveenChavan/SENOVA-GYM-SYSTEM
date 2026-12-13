const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/firebase-config.json") return new Response(null, { status: 404 });
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    const apiKey = env.FIREBASE_WEB_API_KEY;
    if (typeof apiKey !== "string" || !/^AIza[\w-]{35}$/.test(apiKey)) {
      return Response.json({ error: "Sign-in configuration is unavailable." }, { status: 503, headers });
    }
    return Response.json({ apiKey }, { headers });
  },
};
