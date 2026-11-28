const debugRoutes = require("./routes/debug");
const path = require("path");

require("dotenv").config({
  path: path.join(__dirname, ".env"),
});

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");

const { explainCode } = require("./services/ai");
const javaRoutes = require("./routes/java");

const app = express();

const PORT = Number(process.env.PORT) || 5000;

// ========================================
// SUPPORTED LANGUAGES
// ========================================

const SUPPORTED_LANGUAGES = new Set([
  "python",
  "node",
  "c",
  "cpp",
  "java",
]);

// ========================================
// ENVIRONMENT VALIDATION
// ========================================

if (!process.env.GROQ_API_KEY?.trim()) {
  console.error("Missing GROQ_API_KEY");
  process.exit(1);
}

const javaConfigured = Boolean(
  process.env.JDOODLE_CLIENT_ID?.trim() &&
  process.env.JDOODLE_CLIENT_SECRET?.trim()
);

if (!javaConfigured) {
  console.warn(
    "JDoodle credentials missing. Java execution unavailable."
  );
}

// ========================================
// SECURITY MIDDLEWARE
// ========================================

app.disable("x-powered-by");

app.use(helmet());

if (process.env.RENDER === "true") {
  app.set("trust proxy", 1);
}

// ========================================
// CORS CONFIGURATION
// ========================================

const allowedOrigins = (
  process.env.CLIENT_URL ||
  "http://localhost:5173,http://localhost:4173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      const error = new Error("Origin not allowed");

      error.status = 403;

      return callback(error);
    },

    methods: ["GET", "POST", "OPTIONS"],

    allowedHeaders: ["Content-Type"],
  })
);

// Parse JSON requests once.

app.use(
  express.json({
    limit: "64kb",
  })
);

// ========================================
// RATE LIMITING
// ========================================

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 5,

  standardHeaders: "draft-7",

  legacyHeaders: false,

  message: {
    success: false,

    error: "AI request limit reached. Try again shortly.",
  },
});

let activeRequests = 0;

const MAX_ACTIVE_REQUESTS = 2;

// ========================================
// HOMEPAGE
// ========================================

app.get("/", (req, res) => {
  res.json({
    name: "SmartCompiler API",

    version: "3.1.0",

    status: "running",

    supportedLanguages: [
      "Python",
      "JavaScript",
      "C",
      "C++",
      "Java",
    ],

    execution: {
      browser: [
        "Python",
        "JavaScript",
        "C",
        "C++",
      ],

      cloud: javaConfigured ? ["Java"] : [],
    },

    aiProvider: "Groq",
  });
});

// ========================================
// HEALTH CHECK
// ========================================

app.get("/api/health", (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  res.json({
    status: "ok",

    backend: "running",

    execution: {
      browser: [
        "python",
        "node",
        "c",
        "cpp",
      ],

      java: javaConfigured
        ? "jdoodle-configured"
        : "unavailable",
    },

    aiProvider: "Groq",

    javaProvider: "JDoodle",

    javaConfigured,

    timestamp: new Date().toISOString(),
  });
});

// ========================================
// JAVA EXECUTION ROUTE
// ========================================

app.use("/api/java", javaRoutes);
app.use("/api/java", javaRoutes);
app.use("/api/debug", debugRoutes);

// ========================================
// AI EXPLANATION ROUTE
// ========================================

app.post(
  "/api/explain",

  aiLimiter,

  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    const {
      language,
      code,
    } = req.body || {};

    if (!SUPPORTED_LANGUAGES.has(language)) {
      return res.status(400).json({
        success: false,

        error: "Unsupported programming language.",
      });
    }

    if (
      typeof code !== "string" ||
      !code.trim() ||
      code.length > 5000
    ) {
      return res.status(400).json({
        success: false,

        error: "Provide code between 1 and 5000 characters.",
      });
    }

    if (activeRequests >= MAX_ACTIVE_REQUESTS) {
      return res.status(503).json({
        success: false,

        error: "AI service is busy. Please try again.",
      });
    }

    activeRequests++;

    try {
      const explanation = await explainCode(
        language,
        code
      );

      return res.json({
        success: true,

        explanation,
      });

    } catch (error) {
      console.error(
        "AI request failed:",
        error.code || error.name,
        error.response?.status || ""
      );

      if (error.response?.status === 429) {
        return res.status(429).json({
          success: false,

          error: "AI provider quota reached.",
        });
      }

      return res.status(502).json({
        success: false,

        error:
          "Unable to generate AI explanation. Try again.",
      });

    } finally {
      activeRequests--;
    }
  }
);

// ========================================
// LEGACY COMPILATION ENDPOINT
// ========================================

app.post("/api/compile", (req, res) => {
  return res.status(410).json({
    success: false,

    error:
      "This endpoint is discontinued. Python, JavaScript, C and C++ execute in the browser. Java uses /api/java/execute.",
  });
});

// ========================================
// UNKNOWN ROUTES
// ========================================

app.use((req, res) => {
  return res.status(404).json({
    success: false,

    error: "API endpoint not found.",
  });
});

// ========================================
// GLOBAL ERROR HANDLER
// ========================================

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const candidate = Number(
    error.status || error.statusCode
  );

  const status =
    Number.isInteger(candidate) &&
    candidate >= 400 &&
    candidate <= 599
      ? candidate
      : 500;

  if (status >= 500) {
    console.error(
      "Server error:",
      error.name || "UnknownError"
    );
  }

  return res.status(status).json({
    success: false,

    error:
      status === 413
        ? "Request is too large."
        : status === 400
          ? "Invalid request."
          : status === 403
            ? "Access denied."
            : "Internal server error.",
  });
});

// ========================================
// START SERVER
// ========================================

const server = app.listen(
  PORT,
  "0.0.0.0",
  () => {
    console.log("================================");
    console.log("       SMARTCOMPILER API");
    console.log("================================");

    console.log(
      `Server: http://localhost:${PORT}`
    );

    console.log(
      `Environment: ${
        process.env.NODE_ENV || "development"
      }`
    );

    console.log("================================");

    console.log("Python: Browser-based");
    console.log("JavaScript: Browser-based");
    console.log("C: Browser-based");
    console.log("C++: Browser-based");

    console.log(
      `Java: ${
        javaConfigured
          ? "JDoodle configured"
          : "Not configured"
      }`
    );

    console.log("AI Provider: Groq");
    console.log("Judge0: Removed");
    console.log("CheerpJ: Removed");
    console.log("Security: Enabled");

    console.log("================================");
  }
);

// ========================================
// GRACEFUL SHUTDOWN
// ========================================

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;

  shuttingDown = true;

  console.log("Shutting down SmartCompiler API...");

  server.close(() => {
    process.exit(0);
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
