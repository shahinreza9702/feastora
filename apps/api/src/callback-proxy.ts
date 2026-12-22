import express from "express";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const TARGET = "http://localhost:5000";
const ALLOWED_PATHS: string[] = [
  "/api/payments/callbacks/success",
  "/api/payments/callbacks/fail",
  "/api/payments/callbacks/cancel",
  "/api/payments/callbacks/ipn",
];

const app = express();

// Parse urlencoded bodies (SSLCommerz sends application/x-www-form-urlencoded)
app.use(express.urlencoded({ extended: false, limit: "32kb", parameterLimit: 50 }));

// Reject non-POST methods globally (Express 5 compatible middleware)
app.use((_req, res, next) => {
  if (_req.method !== "POST") {
    res.status(405).json({ success: false, message: "Method not allowed" });
    return;
  }
  next();
});

// Reject paths not in the allowed callback set
app.use((req, res, next) => {
  if (!ALLOWED_PATHS.includes(req.path)) {
    res.status(404).json({ success: false, message: "Not found" });
    return;
  }
  next();
});

// Forward only the four allowed POST callback paths
for (const path of ALLOWED_PATHS) {
  app.post(path, async (req, res) => {
    try {
      const targetUrl = `${TARGET}${path}`;

      // Reconstruct form-urlencoded body from parsed req.body
      let bodyString = "";
      if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(req.body)) {
          params.append(key, String(value));
        }
        bodyString = params.toString();
      }

      const response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: bodyString,
        signal: AbortSignal.timeout(15_000),
      });

      const responseBody = await response.text();
      const contentType = response.headers.get("content-type") || "text/plain";
      res.status(response.status).type(contentType).send(responseBody);
    } catch (error) {
      console.error(`[callback-proxy] ${path} error:`, error instanceof Error ? error.message : String(error));
      res.status(502).json({ success: false, message: "Callback forwarding failed" });
    }
  });
}

export default app;

// Only start listening when run directly (not when imported by tests)
let isMain = false;
try {
  isMain = pathToFileURL(process.argv[1] || "").href === import.meta.url;
} catch {
  isMain = false;
}
if (isMain) {
  const server = createServer(app);
  server.listen(5001, () => {
    console.log("[callback-proxy] Listening on http://localhost:5001");
    console.log("[callback-proxy] Allowed POST paths:");
    for (const path of ALLOWED_PATHS) {
      console.log(`[callback-proxy]   POST ${path}`);
    }
  });
}
