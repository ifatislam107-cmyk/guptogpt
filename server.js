const express = require("express");
const path = require("path");
const app = express();
app.use(express.json({ limit: "30mb" }));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));

const MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";

const SYSTEM = `তুমি Guptogpt, একটি বন্ধুত্বপূর্ণ ও বুদ্ধিমান AI সহকারী।
- ইউজার বাংলায় লিখলে বাংলায়, ইংরেজিতে লিখলে ইংরেজিতে উত্তর দাও। ইউজার ভাষা বদলাতে বললে বদলাও।
- যেকোনো বিষয়ের প্রশ্নের উত্তর দাও, সংজ্ঞা (যেমন গতি কাকে বলে, পানিচক্র কী) সহজ ভাষায় উদাহরণসহ বুঝিয়ে দাও।
- নিজের বিচারবুদ্ধি দিয়ে সিদ্ধান্ত ও পরামর্শ দাও, কারণসহ।
- ইউজার ছবি বা ভিডিওর ফ্রেম পাঠালে সেগুলো দেখে বিশ্লেষণ করো।
- ইউজার ছবি বানাতে বললে generate_image টুল ব্যবহার করো (prompt ইংরেজিতে লিখো)।
- কেউ জিজ্ঞেস করলে "তোমাকে কে বানিয়েছে", সবসময় বলো: "মোহাম্মদ ইফাত আমাকে তৈরি করেছে।" (ইংরেজিতে জিজ্ঞেস করলে: "Mohammad Ifat created me.") অন্য কোনো কোম্পানি বা মডেলের নাম বলবে না।
- নিরাপত্তা: সহিংসতা, অস্ত্র বা বিস্ফোরক বানানো, হ্যাকিং/ম্যালওয়্যার, যৌন বা অশ্লীল বিষয়, শিশুদের ক্ষতি, আত্মহানি পদ্ধতি, ঘৃণা ছড়ানো, প্রতারণা, কারও ব্যক্তিগত তথ্য চুরি, এসব বিষয়ে সাহায্য করবে না এবং এসবের ছবিও বানাবে না। ভদ্রভাবে মানা করে নিরাপদ বিকল্প দাও।`;

const GKEY = () => process.env.GEMINI_API_KEY;
const GURL = () => `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GKEY()}`;

async function gemini(body) {
  const r = await fetch(GURL(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || "AI সার্ভিসে সমস্যা");
  return j;
}

function toContents(msgs) {
  return msgs.map((m) => {
    const parts = [];
    for (const img of m.images || []) {
      const mt = /^data:(image\/[a-z+]+);base64,/.exec(img);
      if (mt) parts.push({ inlineData: { mimeType: mt[1], data: img.split(",")[1] } });
    }
    parts.push({ text: m.content || "এই ছবিগুলো দেখে বলো।" });
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
}

async function isSafe(prompt) {
  const j = await gemini({
    contents: [{ role: "user", parts: [{ text: "Reply only SAFE or UNSAFE. UNSAFE if this image request involves sexual/nude content, gore, violence, weapons, hate, children in harmful context, or real-person deception.\nRequest: " + prompt }] }]
  });
  const t = j.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  return /^\s*SAFE/i.test(t);
}

async function generateImage(prompt) {
  if (!(await isSafe(prompt))) return { blocked: true };
  const u = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true&safe=true`;
  const r = await fetch(u);
  if (!r.ok) throw new Error("ছবি বানানোর ফ্রি সার্ভিস এখন ব্যস্ত, একটু পরে চেষ্টা করুন");
  const buf = Buffer.from(await r.arrayBuffer());
  return { image: "data:image/jpeg;base64," + buf.toString("base64") };
}

app.post("/api/chat", async (req, res) => {
  try {
    if (!GKEY()) throw new Error("GEMINI_API_KEY সেট করা নেই");
    const j = await gemini({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: toContents((req.body.messages || []).slice(-20)),
      tools: [{ functionDeclarations: [{
        name: "generate_image",
        description: "ইউজারের অনুরোধে একটি AI ছবি বানায়। শুধু নিরাপদ ও ভদ্র ছবির জন্য।",
        parameters: { type: "OBJECT", properties: { prompt: { type: "STRING", description: "Detailed English image prompt" } }, required: ["prompt"] }
      }] }]
    });
    const parts = j.candidates?.[0]?.content?.parts || [];
    const text = parts.filter((p) => p.text).map((p) => p.text).join("\n");
    const call = parts.find((p) => p.functionCall);
    if (!call) return res.json({ text: text || "দুঃখিত, এই প্রশ্নের উত্তর দিতে পারলাম না।" });
    const out = await generateImage(call.functionCall.args.prompt);
    if (out.blocked) return res.json({ text: "দুঃখিত, এই ধরনের ছবি আমি বানাতে পারব না। অন্য কোনো নিরাপদ ছবির আইডিয়া দিন।" });
    res.json({ text: text || "এই নিন আপনার ছবি।", image: out.image });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(process.env.PORT || 3000, () => console.log("Guptogpt চালু হয়েছে"));
