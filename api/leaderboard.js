import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;
let cachedClient = null;

async function getCollection() {
  if (!uri) {
    throw new Error("Missing MONGODB_URI environment variable");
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
        .sort({ score: -1, updatedAt: 1 })
        .limit(5)
        .toArray();
      return res.status(200).json({ top5 });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const rawName = String(body.name || "").trim().toUpperCase().replace(/[^A-Z0-9 _-]/g, "").slice(0, 16);
      const numericScore = Math.floor(Number(body.score) || 0);

      if (!rawName || numericScore < 0 || numericScore > 999999) {
        return res.status(400).json({ error: "Invalid name or score" });
      }

      const existing = await col.findOne({ name: rawName });
      if (!existing || numericScore > existing.score) {
        await col.updateOne(
          { name: rawName },
          {
            $set: {
              name: rawName,
              score: numericScore,
              updatedAt: new Date()
            }
          },
          { upsert: true }
        );
      }

      const top5 = await col
        .find({}, { projection: { _id: 0, name: 1, score: 1 } })
        .sort({ score: -1, updatedAt: 1 })
        .limit(5)
        .toArray();

      return res.status(200).json({ top5 });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error("Leaderboard API error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}
