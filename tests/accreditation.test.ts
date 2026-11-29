import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildPhotoFileNames,
  collectAccreditationHelpers,
  sanitizeNamePart,
} from "@/lib/accreditation";
import { buildAccreditationWorkbook } from "@/lib/accreditationWorkbook";

function helper(id: string, first: string, last: string, photo: string | null = null) {
  return { id, first_name: first, last_name: last, photo_path: photo };
}

describe("Dateinamen für Fotos", () => {
  it("transliteriert Umlaute und entfernt Sonderzeichen", () => {
    expect(sanitizeNamePart("Müller")).toBe("Mueller");
    expect(sanitizeNamePart("Groß")).toBe("Gross");
    expect(sanitizeNamePart("Anne Marie")).toBe("Anne_Marie");
    expect(sanitizeNamePart("O'Brien")).toBe("OBrien");
  });

  it("vergibt bei gleichen Namen eindeutige Dateinamen", () => {
    const names = buildPhotoFileNames([
      { id: "a", firstName: "Max", lastName: "Mustermann" },
      { id: "b", firstName: "Max", lastName: "Mustermann" },
      { id: "c", firstName: "Anna", lastName: "Müller" },
    ]);
    expect(names.get("a")).toBe("Max_Mustermann.jpg");
    expect(names.get("b")).toBe("Max_Mustermann_2.jpg");
    expect(names.get("c")).toBe("Anna_Mueller.jpg");
  });
});

describe("Akkreditierte Helfer", () => {
  it("zählt jede Person nur einmal, mit aktiver Schicht oder Warteliste (nicht abgesagt), sortiert nach Nachname", () => {
    const max = helper("1", "Max", "Mustermann", "1.jpg");
    const anna = helper("2", "Anna", "Beispiel");
    const cancelled = helper("3", "Karl", "Abgesagt");
    const waiting = helper("4", "Willi", "Wartend", "4.jpg");
    const list = collectAccreditationHelpers([
      { registrations: [{ status: "active", helper: max }, { status: "cancelled", helper: cancelled }] },
      { registrations: [{ status: "active", helper: max }, { status: "active", helper: anna }, { status: "waitlist", helper: waiting }] },
    ]);

    expect(list.map((h) => h.lastName)).toEqual(["Beispiel", "Mustermann", "Wartend"]);
    expect(list.find((h) => h.id === "1")?.hasPhoto).toBe(true);
    expect(list.find((h) => h.id === "2")?.hasPhoto).toBe(false);
    expect(list.find((h) => h.id === "4")?.hasPhoto).toBe(true);
  });
});

describe("Akkreditierungsliste (Excel)", () => {
  it("entspricht dem Layout der Vorlage", async () => {
    const buffer = await buildAccreditationWorkbook(
      [
        { id: "1", firstName: "Max", lastName: "Mustermann", hasPhoto: true, photoFileName: "Max_Mustermann.jpg" },
        { id: "2", firstName: "Anna", lastName: "Beispiel", hasPhoto: false, photoFileName: "Anna_Beispiel.jpg" },
      ],
      { title: "FIS Skisprung Weltcup Titisee-Neustadt 11.12-13.12.2026", verein: "RSV Hochschwarzwald e.V.", funktion: "Arbeitseinsatz" }
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0]!;

    expect(ws.getCell("A1").value).toBe("FIS Skisprung Weltcup Titisee-Neustadt 11.12-13.12.2026");
    expect(ws.getCell("A2").value).toBe("Name Ressort:");
    expect(ws.getCell("A3").value).toBe("Verein:");
    expect(ws.getCell("B3").value).toBe("RSV Hochschwarzwald e.V.");
    expect([1, 2, 3, 4].map((c) => ws.getRow(5).getCell(c).value)).toEqual(["Vorname", "Name", "Funktion", "Bild"]);

    expect([1, 2, 3, 4].map((c) => ws.getRow(6).getCell(c).value)).toEqual([
      "Max", "Mustermann", "Arbeitseinsatz", "Max_Mustermann.jpg",
    ]);
    // Ohne Foto bleibt die Bild-Spalte leer (es gibt keine Datei, die man nennen könnte).
    expect(ws.getRow(7).getCell(4).value ?? "").toBe("");
    expect(ws.getRow(6).height).toBe(100);
    // Umrandete Leerzeilen zum händischen Ergänzen.
    expect(ws.getRow(12).getCell(1).border?.top?.style).toBe("thin");
  });
});

describe("Erinnerungsliste: Helfer ohne Foto", () => {
  it("enthält nur aktive Helfer ohne Foto, mit Link zur echten Adresse, als CSV mit Semikolon", async () => {
    const { collectHelpersWithoutPhoto, buildMissingPhotoCsv } = await import("@/lib/accreditation");
    const withPhoto = { ...helper("1", "Max", "Mustermann", "1.jpg"), email: "max@example.org", edit_token: "tok1" };
    const noPhoto = { ...helper("2", "Anna", "Müller"), email: "anna@example.org", phone: "0171 1", edit_token: "tok2" };
    const cancelledOnly = { ...helper("3", "Karl", "Abgesagt"), edit_token: "tok3" };

    const rows = collectHelpersWithoutPhoto(
      [
        { registrations: [{ status: "active", helper: withPhoto }, { status: "active", helper: noPhoto }] },
        { registrations: [{ status: "cancelled", helper: cancelledOnly }, { status: "active", helper: noPhoto }] },
      ],
      "https://weltcup2026.example.dev/"
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("Aktiv");
    expect(rows[0]?.link).toBe("https://weltcup2026.example.dev/meine-anmeldung/tok2");

    const csv = buildMissingPhotoCsv(rows);
    expect(csv.startsWith("﻿Vorname;Nachname;E-Mail;Telefon;Persönlicher Link")).toBe(true);
    expect(csv).toContain("Anna;Müller;anna@example.org;0171 1;https://weltcup2026.example.dev/meine-anmeldung/tok2");
  });
});

describe("Excel: Helfer ohne Foto", () => {
  it("enthält aktive und Wartelisten-Personen mit Status und Link", async () => {
    const { collectHelpersWithoutPhoto } = await import("@/lib/accreditation");
    const { buildMissingPhotoWorkbook } = await import("@/lib/accreditationWorkbook");
    const waiting = { ...helper("5", "Willi", "Wartend"), email: "willi@example.org", edit_token: "tok5" };
    const rows = collectHelpersWithoutPhoto(
      [{ registrations: [{ status: "waitlist", helper: waiting }] }],
      "https://weltcup2026.example.dev"
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildMissingPhotoWorkbook(rows, "RSV"));
    const ws = wb.worksheets[0]!;
    expect([1, 2, 3, 4, 5, 6].map((c) => ws.getRow(1).getCell(c).value)).toEqual([
      "Vorname", "Nachname", "Status", "E-Mail", "Telefon", "Persönlicher Link",
    ]);
    expect(ws.getRow(2).getCell(3).value).toBe("Warteliste");
    expect(ws.getRow(2).getCell(6).value).toBe("https://weltcup2026.example.dev/meine-anmeldung/tok5");
  });
});
