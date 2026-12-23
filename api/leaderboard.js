import { MongoClient } from "mongodb";

const uri = (process.env.MONGODB_URI || "").trim().replace(/^["']|["']$/g, "");
let cachedClient = null;

async function getCollection() {
  if (!uri) {
    throw new Error("MONGODB_URI environment variable is missing on Vercel.");
  }
  if (!cachedClient) {
    cachedClient = new MongoClient(uri);
    await cachedClient.connect();
  }
  return cachedClient.db("asteroid_runner").collection("leaderboard");
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  try {
    const col = await getCollection();

    if (req.method === "GET") {
      const top5 = await col
        .find({}, { projection: { _id: 0, name: 1, score: 1 } })
        .sort({ score: -1 })
        .limit(5)
        .toArray();
      return res.status(200).json({ ok: true, top5 });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const cleanName = String(body.name || "").trim().toUpperCase().slice(0, 16);
      const numericScore = Math.floor(Number(body.score) || 0);

      if (!cleanName || numericScore <= 0) {
        return res.status(400).json({ ok: false, error: "Invalid name or score" });
      }

      const existing = await col.findOne({ name: cleanName });
      if (!existing) {
        await col.insertOne({ name: cleanName, score: numericScore, updatedAt: new Date() });
      } else if (numericScore > existing.score) {
        await col.updateOne(
          { name: cleanName },
          { $set: { score: numericScore, updatedAt: new Date() } }
        );
      }

      const top5 = await col
        .find({}, { projection: { _id: 0, name: 1, score: 1 } })
        .sort({ score: -1 })
        .limit(5)
        .toArray();

      return res.status(200).json({ ok: true, top5 });
    }

    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (err) {
    console.error("Leaderboard API error:", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
}
