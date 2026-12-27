import { connection, type NextRequest } from "next/server";
import { searchServices } from "@/composition";
import { RequestBody } from "../../_lib/params";
import { asPerson, jsonBody } from "../../_lib/person";

// GET /api/me/requests: the companies you've asked for, and what came of it
export async function GET(request: NextRequest) {
  await connection();
  return asPerson(request, (person) => searchServices().myRequests(person.id));
}

// POST /api/me/requests {name, careersUrl, note}: asks for a company. Only a person reads it.
export async function POST(request: NextRequest) {
  await connection();
  return asPerson(request, async (person) => searchServices().requestCompany(person.id, RequestBody.parse(await jsonBody(request))));
}
