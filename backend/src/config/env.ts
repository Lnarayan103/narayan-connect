import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  // Only enable when bound inside a private Docker network behind Cloudflare Tunnel; never publish the API port.
  ALLOW_INSECURE_PROXY: z.coerce.boolean().default(false),
  TLS_CERT_PATH: z.string().optional(),
  TLS_KEY_PATH: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8765),
  DATABASE_PATH: z.string().min(1).default('./data/narayan-connect-v1.sqlite'),
  FILE_STORAGE_PATH: z.string().min(1).default('./data/files'),
  MAX_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).max(200*1024*1024).default(50*1024*1024),
  JWT_SECRET: z.string().min(48),
  BOOTSTRAP_SECRET: z.string().min(32),
  PAIRING_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(10080).default(720),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MAX_JSON_BODY: z.string().default('256kb')
});

export const env = schema.parse(process.env);
if (!!env.TLS_CERT_PATH !== !!env.TLS_KEY_PATH) throw new Error('TLS_CERT_PATH and TLS_KEY_PATH must be configured together');
export const allowedOrigins = env.CORS_ORIGIN.split(',').map(v => v.trim()).filter(Boolean);
