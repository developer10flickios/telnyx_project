import "server-only";
import { z } from "zod";

const envSchema = z.object({
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  AUTH_URL: z.string().url().optional(),
  TELNYX_API_KEY: z.string().min(1, "TELNYX_API_KEY is required"),
});

export function getEnv() {
  const parsed = envSchema.safeParse({
    MONGODB_URI: process.env.MONGODB_URI,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_URL: process.env.AUTH_URL,
    TELNYX_API_KEY: process.env.TELNYX_API_KEY || process.env.TELNYX_API,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  return parsed.data;
}

export function getMongoUri(): string {
  return getEnv().MONGODB_URI;
}

export function getTelnyxApiKey(): string {
  return getEnv().TELNYX_API_KEY.trim();
}
