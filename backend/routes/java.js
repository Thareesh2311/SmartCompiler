
const express = require("express");

const {
  rateLimit,
} = require("express-rate-limit");

const {
  executeJava,
  JDoodleError,
} = require("../services/jdoodle");

const router = express.Router();

const MAX_CODE = 20000;

const MAX_STDIN = 5000;

// JAVA RATE LIMITER
const javaLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 3,

  standardHeaders: "draft-7",

  legacyHeaders: false,

  handler: (req, res) => {
    return res.status(429).json({
      success: false,

      error:
        "Too many Java requests. " +
        "Please wait one minute.",
    });
  },
});

// Prevent simultaneous provider executions.

let executionInProgress = false;

// JAVA EXECUTION ENDPOINT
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

    // VALIDATE SOURCE CODE

    if (
      typeof code !== "string" ||
      !code.trim()
    ) {
      return res.status(400).json({
        success: false,

        error:
          "Java source code is required.",
      });
    }

    if (code.length > MAX_CODE) {
      return res.status(400).json({
        success: false,

        error:
          `Java source code cannot exceed ${MAX_CODE} characters.`,
      });
    }

    // VALIDATE STANDARD INPUT

    if (typeof stdin !== "string") {
      return res.status(400).json({
        success: false,

        error:
          "Standard input must be text.",
      });
    }

    if (stdin.length > MAX_STDIN) {
      return res.status(400).json({
        success: false,

        error:
          `Standard input cannot exceed ${MAX_STDIN} characters.`,
      });
    }

    // Normalize Windows line endings.
    // Preserve whitespace and input content.

    const normalizedInput = stdin.replace(
      /\r\n?/g,
      "\n"
    );

    // ====================================
    // CONCURRENCY PROTECTION
    // ====================================

    if (executionInProgress) {
      return res.status(429).json({
        success: false,

        error:
          "Another Java program is running. " +
          "Please try again shortly.",
      });
    }

    executionInProgress = true;

    try {
      // EXECUTE THROUGH JDOODLE

      const result = await executeJava(
        code,
        normalizedInput
      );

      // The browser may have cancelled
      // while remote execution continued.

      if (
        res.destroyed ||
        res.writableEnded
      ) {
        return;
      }

      return res.status(200).json(result);

    } catch (error) {
      if (
        res.destroyed ||
        res.writableEnded
      ) {
        return;
      }

      // Known provider errors.

      if (error instanceof JDoodleError) {
        return res
          .status(error.status)
          .json({
            success: false,

            error: error.message,
          });
      }

      // Unexpected errors.
      // Do not expose credentials or
      // internal provider request details.

      console.error(
        "Java execution service failed."
      );

      return res.status(500).json({
        success: false,

        error:
          "Java execution failed unexpectedly.",
      });

    } finally {
      executionInProgress = false;
    }
  }
);

module.exports = router;
