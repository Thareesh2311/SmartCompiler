
const express = require("express");

const { rateLimit } =
  require("express-rate-limit");

const {
  executeJava,
  JDoodleError,
} = require("../services/jdoodle");

const router = express.Router();

// ========================================
// JAVA RATE LIMITER
// ========================================

const javaLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 3,

  standardHeaders: "draft-7",

  legacyHeaders: false,

  handler: (req, res) => {
    return res.status(429).json({
      success: false,

      error:
        "Too many Java requests. Please wait one minute.",
    });
  },
});

let executionInProgress = false;

// ========================================
// JAVA EXECUTION ENDPOINT
// ========================================

router.post(
  "/execute",

  javaLimiter,

  async (req, res) => {
    res.setHeader(
      "Cache-Control",
      "no-store"
    );

    const {
      code,
      stdin = "",
    } = req.body || {};

    // Validate source code.

    if (
      typeof code !== "string" ||
      !code.trim()
    ) {
      return res.status(400).json({
        success: false,

        error: "Java source code is required.",
      });
    }

    if (code.length > 20000) {
      return res.status(400).json({
        success: false,

        error:
          "Java source code cannot exceed 20000 characters.",
      });
    }

    // Validate standard input.

    if (
      typeof stdin !== "string" ||
      stdin.length > 5000
    ) {
      return res.status(400).json({
        success: false,

        error:
          "Standard input cannot exceed 5000 characters.",
      });
    }

    // Prevent simultaneous Java requests.

    if (executionInProgress) {
      return res.status(429).json({
        success: false,

        error:
          "Another Java program is running. Please try again shortly.",
      });
    }

    executionInProgress = true;

    try {
      const result = await executeJava(
        code,
        stdin
      );

      return res.status(200).json(result);

    } catch (error) {
      if (error instanceof JDoodleError) {
        return res.status(error.status).json({
          success: false,

          error: error.message,
        });
      }

      console.error(
        "Java execution service failed."
      );

      return res.status(500).json({
        success: false,

        error: "Java execution failed.",
      });

    } finally {
      executionInProgress = false;
    }
  }
);

// ========================================
// COMMONJS EXPORT
// ========================================

module.exports = router;
