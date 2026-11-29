const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

// Load .env from backend root if present; existing process.env takes precedence.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535),
  NODE_ENV: z.enum(['development', 'test', 'production']),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  FRONTEND_URL: z.string().url('FRONTEND_URL must be a valid URL'),
  ACCESS_TOKEN_SECRET: z
    .string()
    .min(16, 'ACCESS_TOKEN_SECRET must be at least 16 characters'),
  SESSION_SECRET: z
    .string()
    .min(16, 'SESSION_SECRET must be at least 16 characters'),
  UPLOAD_PROVIDER: z.enum(['local', 's3', 'cloudinary']),
  UPLOAD_DIRECTORY: z.string().min(1, 'UPLOAD_DIRECTORY is required'),
  MAX_UPLOAD_MB: z.coerce.number().positive('MAX_UPLOAD_MB must be > 0').max(50),
  RANKING_DECAY_EXPONENT: z.coerce.number().min(0).max(10).default(1.5),
});

/**
 * Validates required startup environment variables.
 * Exits with code 1 and a clear message if any variable is missing or invalid.
 */
function validateEnvironment(rawEnv = process.env, { exitOnError = true } = {}) {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('\n');
    const message = `Startup environment validation failed:\n${details}`;
    if (exitOnError) {
      // eslint-disable-next-line no-console
      console.error(message);
      process.exit(1);
    }
    throw new Error(message);
  }
  return result.data;
}

// Validate immediately outside test environments so startup scripts fail fast.
let runtimeEnv =
  process.env.NODE_ENV === 'test'
    ? null
    : validateEnvironment(process.env, { exitOnError: true });

function setEnv(config) {
  runtimeEnv = config;
}

function getEnv() {
  return runtimeEnv || validateEnvironment(process.env, { exitOnError: false });
}

module.exports = {
  env: runtimeEnv,
  getEnv,
  setEnv,
  validateEnvironment,
};
