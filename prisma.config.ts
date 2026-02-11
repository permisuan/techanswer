// Prisma 7 configuration for SQLite
import { defineConfig } from "prisma/config";
import path from "path";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // SQLite database file path
    url: "file:" + path.join(process.cwd(), "prisma/dev.db"),
  },
});
