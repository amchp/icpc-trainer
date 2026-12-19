// Vite exposes public build variables as strings. Validate only what this client uses.
const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim()
  || import.meta.env.CLERK_PUBLISHABLE_KEY?.trim()
  || "";

if (!publishableKey && import.meta.env.MODE !== "test") {
  throw new Error("VITE_CLERK_PUBLISHABLE_KEY or CLERK_PUBLISHABLE_KEY is required.");
}

export const env = {
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL?.trim() || undefined,
  VITE_CLERK_PUBLISHABLE_KEY: publishableKey
} as const;
