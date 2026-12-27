import type { NextRequest } from "next/server";
import { services } from "@/composition";
import { ChangesQuery, paramsOf } from "../_lib/params";
import { respond } from "../_lib/respond";

const DAYS = 30;

// GET /api/changes?company=1: the last 30 days, newest first, and how the latest check went
export async function GET(request: NextRequest) {
  return respond(async () => {
    const { company } = ChangesQuery.parse(paramsOf(request.nextUrl.searchParams));
    return services().getChanges({ days: DAYS, companyId: company });
  });
}
