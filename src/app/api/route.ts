import { NextResponse } from "next/server";

// W22: force-static keeps this handler compatible with `output: "export"`
// (static site build) while remaining a plain JSON GET in standalone mode.
export const dynamic = "force-static";

export async function GET() {
  return NextResponse.json({ message: "Hello, world!" });
}