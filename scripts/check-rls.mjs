import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const migrationsDir = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

const sql = files.map((f) => readFileSync(join(migrationsDir, f), "utf8")).join("\n");

const createdTables = [...sql.matchAll(/create\s+table\s+public\.([a-z0-9_]+)/gi)].map((m) =>
  m[1].toLowerCase()
);
const rlsEnabled = new Set(
  [...sql.matchAll(/alter\s+table\s+public\.([a-z0-9_]+)\s+enable\s+row\s+level\s+security/gi)].map(
    (m) => m[1].toLowerCase()
  )
);
const hasPolicy = new Set(
  [...sql.matchAll(/create\s+policy\s+[a-z0-9_]+\s+on\s+public\.([a-z0-9_]+)/gi)].map((m) =>
    m[1].toLowerCase()
  )
);

const missingRls = createdTables.filter((t) => !rlsEnabled.has(t));
const missingPolicy = createdTables.filter((t) => !hasPolicy.has(t));

if (missingRls.length > 0 || missingPolicy.length > 0) {
  console.error("RLS audit failed:");
  if (missingRls.length > 0) {
    console.error("  Tables without ENABLE ROW LEVEL SECURITY:", missingRls.join(", "));
  }
  if (missingPolicy.length > 0) {
    console.error("  Tables without any CREATE POLICY:", missingPolicy.join(", "));
  }
  process.exit(1);
}

console.log(
  `RLS audit passed: ${createdTables.length} public tables checked, 0 missing RLS, 0 missing policies.`
);
