import { connection } from "next/server";
import { services } from "@/composition";
import { respond } from "../_lib/respond";

// GET /api/companies: every company followed, with its open jobs and last run
export async function GET() {
  await connection(); // read the database on every request, never at build time
  return respond(() => services().getCompanies());
}
