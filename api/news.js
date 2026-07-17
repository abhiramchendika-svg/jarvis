/**
 * Vercel serverless proxy for NewsAPI.
 * Needed because NewsAPI's free tier rejects browser (CORS) requests from
 * any origin except localhost. This function holds NO secrets — it simply
 * forwards the caller's own apiKey to newsapi.org and returns the JSON.
 *
 * GET /api/news?path=top-headlines&category=technology&apiKey=<user key>
 */
export default async function handler(req, res) {
  const { path, ...params } = req.query;
  if (path !== "top-headlines" && path !== "everything") {
    return res.status(400).json({ status: "error", message: "path must be top-headlines or everything" });
  }
  if (!params.apiKey) {
    return res.status(400).json({ status: "error", message: "apiKey required" });
  }
  try {
    const qs = new URLSearchParams(params).toString();
    const r = await fetch(`https://newsapi.org/v2/${path}?${qs}`, {
      headers: { "User-Agent": "jarvis-pwa" },
    });
    const j = await r.json();
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(r.status).json(j);
  } catch (e) {
    return res.status(502).json({ status: "error", message: "news upstream unreachable" });
  }
}
