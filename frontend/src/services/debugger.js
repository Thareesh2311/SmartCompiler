
const API_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV
    ? "http://localhost:5000"
    : "")
).replace(/\/+$/, "");

export async function requestDebugAnalysis(
  language,
  code,
  error = "",
  signal
) {
  if (!API_URL) {
    throw new Error(
      "Backend URL is not configured."
    );
  }

  if (!code.trim()) {
    throw new Error(
      "Please enter source code."
    );
  }

  if (code.length > 5000) {
    throw new Error(
      "AI debugging supports up to 5000 characters."
    );
  }

  const timeoutSignal =
    AbortSignal.timeout(90000);

  const requestSignal = signal
    ? AbortSignal.any([
        signal,
        timeoutSignal,
      ])
    : timeoutSignal;

  try {
    const response = await fetch(
      `${API_URL}/api/debug`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        signal: requestSignal,

        body: JSON.stringify({
          language,
          code,
          error: String(error).slice(0, 8000),
        }),
      }
    );

    const data = await response.json().catch(
      () => null
    );

    if (!response.ok || !data?.success) {
      throw new Error(
        data?.error ||
        "Unable to analyze the program."
      );
    }

    if (
      !data.diagnosis ||
      typeof data.diagnosis.explanation !== "string"
    ) {
      throw new Error(
        "Invalid debugging response."
      );
    }

    return data.diagnosis;

  } catch (error) {
    if (signal?.aborted) {
      throw new Error(
        "Debug analysis cancelled."
      );
    }

    if (timeoutSignal.aborted) {
      throw new Error(
        "Debug analysis timed out."
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        "Unable to connect to the debugging backend."
      );
    }

    throw error;
  }
}
