import type { NextRequest } from "next/server";
import { services } from "@/composition";
import { JobsQuery, paramsOf } from "../_lib/params";
import { respond } from "../_lib/respond";

// GET /api/jobs?q=systems+engineer&company=1&removed=1: open (or removed) jobs whose title matches
export async function GET(request: NextRequest) {
  return respond(async () => {
    const { q, company, removed } = JobsQuery.parse(paramsOf(request.nextUrl.searchParams));
    return services().getJobs({ query: q, companyId: company, removed });
  });
}
