import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: './platform/server/db/schema.ts',
  out: './platform/server/db/migrations',
})
