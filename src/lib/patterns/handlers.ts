import { type NextRequest, NextResponse } from "next/server";
import { authenticated } from "../ai/handlers";
import { clusterAsks, listPatterns } from "./store";

const failure = "Patterns are unavailable. Try again shortly.";
const respond = async () =>
  NextResponse.json(await listPatterns(), {
    headers: { "Cache-Control": "no-store" },
  });

export function getPatterns(request: NextRequest) {
  return authenticated(request, "viewer", failure, respond);
}

export function postPatterns(request: NextRequest) {
  return authenticated(request, "member", failure, async () => {
    await clusterAsks();
    return respond();
  });
}
