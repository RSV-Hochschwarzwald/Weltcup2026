import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getActiveEventAdmin, getShiftsWithRegistrations } from "@/lib/adminData";
import { buildMissingPhotoCsv, collectHelpersWithoutPhoto } from "@/lib/accreditation";

export const runtime = "nodejs";

/**
 * Liste aller Helfer ohne Foto inkl. persönlichem Link - Grundlage für die
 * Erinnerungs-Mail/-Nachricht. Nur für Admins: Die Links sind geheime
 * Zugangsschlüssel zur jeweiligen Anmeldung.
 */
export async function GET(request: Request) {
  try {
    await requireRole("admin");
  } catch (e) {
    if (e instanceof AuthError) {
      return NextResponse.json({ message: "Nicht berechtigt." }, { status: e.code === "forbidden" ? 403 : 401 });
    }
    throw e;
  }

  const event = await getActiveEventAdmin();
  if (!event) return NextResponse.json({ message: "Kein aktives Event." }, { status: 404 });

  const shifts = await getShiftsWithRegistrations(event.id);
  // Die Links nutzen die tatsächliche Adresse, unter der der Admin die Seite gerade aufruft.
  const rows = collectHelpersWithoutPhoto(shifts, new URL(request.url).origin);

  return new NextResponse(buildMissingPhotoCsv(rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="Helfer_ohne_Foto.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
