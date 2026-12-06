import { z } from "zod"

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined))

const booleanFlag = z
  .string()
  .optional()
  .transform((value) => value === "true" || value === "1")

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: optionalString.pipe(z.url().default("http://localhost:3000")),
  NEXT_PUBLIC_SUPABASE_URL: optionalString,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalString,
  DATABASE_URL: optionalString,
  COMPOSIO_API_KEY: optionalString,
  COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID: optionalString,
  COMPOSIO_WEBHOOK_SECRET: optionalString,
  ANTHROPIC_API_KEY: optionalString,
  ANTHROPIC_MODEL: optionalString.pipe(z.string().default("claude-sonnet-5-5")),
  TRIGGER_SECRET_KEY: optionalString,
  TRIGGER_PROJECT_REF: optionalString,
  META_APP_SECRET: optionalString,
  META_WEBHOOK_VERIFY_TOKEN: optionalString,
  INSTAGRAM_SYNC_INTERVAL_MINUTES: optionalString
    .transform((value) => (value === undefined ? 5 : Number(value)))
    .pipe(z.number().int().min(1).max(59)),
  DEMO_MODE: booleanFlag,
  DEMO_SESSION_SECRET: optionalString,
})

export type Env = z.infer<typeof schema>

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConfigError"
  }
}

let cached: Env | undefined

export function env(): Env {
  if (cached) return cached
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ")
    throw new ConfigError(`Invalid environment configuration. ${problems}`)
  }
  cached = parsed.data
  return cached
}

export function resetEnvCache() {
  cached = undefined
}

export function features() {
  const e = env()
  return {
    supabase: Boolean(e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    database: Boolean(e.DATABASE_URL),
    composio: Boolean(e.COMPOSIO_API_KEY),
    anthropic: Boolean(e.ANTHROPIC_API_KEY),
    trigger: Boolean(e.TRIGGER_SECRET_KEY),
    metaWebhooks: Boolean(e.META_APP_SECRET && e.META_WEBHOOK_VERIFY_TOKEN),
    composioWebhooks: Boolean(e.COMPOSIO_WEBHOOK_SECRET),
    // Demo sessions are signed cookies, so a production deployment must supply its own secret.
    demo: e.DEMO_MODE && (e.NODE_ENV !== "production" || Boolean(e.DEMO_SESSION_SECRET)),
    demoNeedsSecret: e.DEMO_MODE && e.NODE_ENV === "production" && !e.DEMO_SESSION_SECRET,
  }
}

function required<K extends keyof Env>(key: K, hint: string): NonNullable<Env[K]> {
  const value = env()[key]
  if (value === undefined || value === null || value === "") {
    throw new ConfigError(`${key} is not set. ${hint}`)
  }
  return value as NonNullable<Env[K]>
}

export const requireEnv = {
  composioApiKey: () =>
    required("COMPOSIO_API_KEY", "Add your Composio API key to connect Instagram accounts."),
  anthropicApiKey: () =>
    required("ANTHROPIC_API_KEY", "Add your Anthropic API key to enable Claude."),
  databaseUrl: () =>
    required("DATABASE_URL", "Add a Postgres connection string, or set DEMO_MODE=true."),
  supabaseUrl: () =>
    required("NEXT_PUBLIC_SUPABASE_URL", "Add your Supabase project URL to enable sign-in."),
  supabaseKey: () =>
    required(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "Add your Supabase publishable key to enable sign-in."
    ),
  metaAppSecret: () =>
    required("META_APP_SECRET", "Needed to verify Meta webhook signatures."),
  composioWebhookSecret: () =>
    required("COMPOSIO_WEBHOOK_SECRET", "Needed to verify Composio webhook signatures."),
}

export function demoSessionSecret(): string {
  const e = env()
  if (e.DEMO_SESSION_SECRET) return e.DEMO_SESSION_SECRET
  if (e.NODE_ENV === "production") {
    throw new ConfigError("DEMO_SESSION_SECRET is required in production when DEMO_MODE=true.")
  }
  return "dev-only-demo-session-secret"
}
