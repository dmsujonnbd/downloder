import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import cors from "cors";
import youtubedl from "youtube-dl-exec";
import { fileURLToPath } from "url";
import ffmpeg from "ffmpeg-static";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // API Routes
  const apiRouter = express.Router();
  
  // Simple IP Rate Limiting for API
  const rateLimitMap = new Map<string, { count: number, lastReset: number }>();
  const RATE_LIMIT = 50; 
  const WINDOW_MS = 60 * 1000; 

  apiRouter.use((req, res, next) => {
    const ip = req.ip || "unknown";
    const now = Date.now();
    const consumer = rateLimitMap.get(ip) || { count: 0, lastReset: now };

    if (now - consumer.lastReset > WINDOW_MS) {
      consumer.count = 1;
      consumer.lastReset = now;
    } else {
      consumer.count++;
    }

    rateLimitMap.set(ip, consumer);

    if (consumer.count > RATE_LIMIT) {
      return res.status(429).json({ error: "Too many requests. Please wait a minute." });
    }
    next();
  });

  apiRouter.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  apiRouter.post("/info", async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL is required" });

    if (!url.toLowerCase().includes("tiktok.com")) {
      return res.status(400).json({ error: "Only TikTok URLs are supported by this downloader." });
    }

    try {
      const info = await youtubedl(url, {
        dumpSingleJson: true,
        noCheckCertificates: true,
        noWarnings: true,
        preferFreeFormats: true,
        noCacheDir: true,
        ffmpegLocation: ffmpeg as string,
        extractorArgs: 'youtube:player_client=android,ios;player_skip=configs',
        addHeader: [
          'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          'Accept-Language: en-US,en;q=0.9',
          'Referer: https://m.youtube.com/',
          'Origin: https://m.youtube.com',
          'Sec-Ch-Ua: "Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
          'Sec-Ch-Ua-Mobile: ?0',
          'Sec-Ch-Ua-Platform: "Windows"',
          'Sec-Fetch-Dest: document',
          'Sec-Fetch-Mode: navigate',
          'Sec-Fetch-Site: cross-site',
          'Sec-Fetch-User: ?1',
          'Upgrade-Insecure-Requests: 1'
        ],
        format: "best",
        geoBypass: true,
        noCheckCertificates: true,
      });
      res.json(info);
    } catch (error: any) {
      console.error("Error fetching info:", error);
      let cleanMessage = error.message || "Unknown error";
      
      if (cleanMessage.includes("confirm you’re not a bot") || cleanMessage.includes("403") || cleanMessage.includes("Sign in") || cleanMessage.includes("blocked") || cleanMessage.includes("unplayable") || cleanMessage.includes("Sign in to confirm")) {
        cleanMessage = "Security Block: Access from this server is restricted. Please try again in 30 minutes.";
      } else if (cleanMessage.includes("ERROR:")) {
        cleanMessage = cleanMessage.split("ERROR:").pop()?.trim() || cleanMessage;
      }
      
      res.status(500).json({ error: cleanMessage });
    }
  });

  apiRouter.get("/download", async (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).send("URL required");

    if (!(url as string).toLowerCase().includes("tiktok.com")) {
      return res.status(400).send("Only TikTok URLs are supported.");
    }

    const filename = `sujon_tiktok_download_${Date.now()}.mp4`;
    
    res.header("Content-Disposition", `attachment; filename="${filename}"`);
    res.header("Content-Type", "video/mp4");

    try {
      const flags: any = {
        output: "-",
        noCheckCertificates: true,
        noWarnings: true,
        noCacheDir: true,
        ffmpegLocation: ffmpeg as string,
        extractorArgs: 'youtube:player_client=android,ios;player_skip=configs',
        addHeader: [
          'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept: */*',
          'Accept-Language: en-US,en;q=0.9',
          'Referer: https://m.youtube.com/'
        ],
        geoBypass: true,
        format: "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
      };

      const subprocess = youtubedl.exec(url as string, flags);

      if (subprocess.stdout) {
        subprocess.stdout.pipe(res);
      }

      subprocess.on("error", (err) => {
        console.error("Download process error:", err);
        if (!res.headersSent) {
          res.status(500).json({ error: "Stream error: Failed to process the download. Please try again later." });
        }
      });

      req.on("close", () => {
        subprocess.kill();
      });

    } catch (error: any) {
      console.error("Exec error:", error);
      if (!res.headersSent) res.status(500).send(error.message);
    }
  });

  app.use("/api", apiRouter);

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
