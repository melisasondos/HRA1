import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env.DATABASE_URL?.trim();
const sqlHost = process.env.SQL_HOST?.trim() || '127.0.0.1';
const sqlDbName = process.env.SQL_DB_NAME?.trim() || 'petro_hra_bipc';
const user = process.env.SQL_ADMIN_USER?.trim() || process.env.SQL_USER?.trim() || 'postgres';
const password = process.env.SQL_ADMIN_PASSWORD?.trim() || process.env.SQL_PASSWORD?.trim() || '';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: databaseUrl
    ? {
        url: databaseUrl,
      }
    : {
        host: sqlHost,
        user,
        password,
        database: sqlDbName,
        ssl: false,
      },
  verbose: true,
});
