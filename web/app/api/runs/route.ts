import { connection } from "next/server";
import { services } from "@/composition";
import { respond } from "../_lib/respond";

const DAYS = 14;

// GET /api/runs: the latest day stage by stage, and the last 14 days' runs
export async function GET() {
  await connection(); // read the database on every request, never at build time
  return respond(() => services().getRuns({ days: DAYS }));
}
