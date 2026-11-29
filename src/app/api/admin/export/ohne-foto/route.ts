import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getActiveEventAdmin, getShiftsWithRegistrations } from "@/lib/adminData";
import { buildMissingPhotoCsv, collectHelpersWithoutPhoto } from "@/lib/accreditation";
import { buildMissingPhotoWorkbook } from "@/lib/accreditationWorkbook";
import { config } from "@/lib/config";

export const runtime = "nodejs";

/**
 * Liste aller Helfer (aktiv + Warteliste) ohne Foto inkl. persönlichem Link - Grundlage für die
 * Erinnerungs-Mail/-Nachricht. Nur für Admins: Die Links sind geheime
 * Zugangsschlüssel zur jeweiligen Anmeldung. Standard: Excel; mit ?format=csv als CSV.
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

  const url = new URL(request.url);
  if (url.searchParams.get("format") !== "csv") {
    const buffer = await buildMissingPhotoWorkbook(rows, config.organizationName);
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Helfer_ohne_Foto.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return new NextResponse(buildMissingPhotoCsv(rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="Helfer_ohne_Foto.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
