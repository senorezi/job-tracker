import { connection, type NextRequest } from "next/server";
import { searchServices } from "@/composition";
import { paramsOf, SearchBody, SearchId } from "../../_lib/params";
import { asPerson, jsonBody } from "../../_lib/person";

const idOf = (request: NextRequest) => SearchId.parse(paramsOf(request.nextUrl.searchParams)).id;

// GET /api/me/searches: your searches, the open jobs each matches, and what changed
export async function GET(request: NextRequest) {
  await connection();
  return asPerson(request, (person) => searchServices().mySearches(person.id));
}

// POST /api/me/searches {query, companyIds}: saves one. Every write answers like GET.
export async function POST(request: NextRequest) {
  await connection();
  return asPerson(request, async (person) => searchServices().addSearch(person.id, SearchBody.parse(await jsonBody(request))));
}

// PUT /api/me/searches?id=5 {query, companyIds}: changes one
export async function PUT(request: NextRequest) {
  await connection();
  return asPerson(request, async (person) =>
    searchServices().changeSearch(person.id, idOf(request), SearchBody.parse(await jsonBody(request))),
  );
}

// DELETE /api/me/searches?id=5: removes one
export async function DELETE(request: NextRequest) {
  await connection();
  return asPerson(request, async (person) => searchServices().removeSearch(person.id, idOf(request)));
}
