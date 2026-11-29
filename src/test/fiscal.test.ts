import { describe, it, expect } from "vitest";
import {
  validateNIF,
  buildSaftXml,
  formatFiscalNumber,
  generateDocHash,
  TAX_EXEMPTION_CODES,
} from "@/lib/fiscalRules";

describe("AGT fiscal rules & compliance", () => {
  it("accepts a 9-digit Angolan NIF", () => {
    expect(validateNIF("541700000")).toBe(true);
  });

  it("rejects NIFs that are not exactly 9 digits", () => {
    expect(validateNIF("5417000000")).toBe(false);
    expect(validateNIF("54170000")).toBe(false);
    expect(validateNIF("54170000A")).toBe(false);
  });

  it("formats sequential numbers per series", () => {
    expect(formatFiscalNumber("FT 2026", 2)).toBe("FT 2026/2");
  });

  it("generates deterministic AGT hash and 4-character control code", () => {
    const { hash, hashControl } = generateDocHash("2026-11-29", "2026-11-29T14:30:00", "FT 2026/1", 114.00);
    expect(hash.length).toBeGreaterThan(50);
    expect(hashControl).toMatch(/^[A-Z0-9]{4}$/);
  });

  it("includes AGT tax exemption code descriptions", () => {
    expect(TAX_EXEMPTION_CODES["M02"]).toContain("Artigo 12.º do CIVA");
    expect(TAX_EXEMPTION_CODES["M10"]).toContain("Regime Simplificado");
  });

  it("SAF-T (AO) includes MasterFiles, Hash, HashControl, and TaxExemptionCode for 0% IVA", () => {
    const base = {
      store_id: "s",
      status: "emitted",
      customer_id: null,
      customer_nif: "540000001",
      customer_address: "Luanda",
      issue_date: "2026-03-01",
      subtotal: 100,
      iva_rate: 0,
      iva_amount: 0,
      tax_exemption_code: "M02",
      currency: "AOA",
      hash: "HASH_SAMPLE_123",
      hash_control: "W9K2",
      notes: null,
      reason: null,
      corrected_invoice_id: null,
      source_order_id: null,
      created_at: "",
    } as const;

    const xml = buildSaftXml(
      { name: "Loja GT", nif: "541700000", softwareValidationNumber: "123/AGT/2026" },
      [
        { ...base, id: "1", doc_type: "FT", series: "FT 2026", number: 1, customer_name: "Cliente A", total: 100 },
        { ...base, id: "2", doc_type: "NC", series: "NC 2026", number: 1, customer_name: "Cliente A", total: 100, reason: "erro na quantidade" },
      ] as any,
      [{ id: "it1", invoice_id: "1", description: "Serviço de Consultoria", quantity: 1, unit_price: 100, line_subtotal: 100, iva_rate: 0, iva_amount: 0, line_total: 100 }],
      2026
    );

    expect(xml).toContain("<SoftwareValidationNumber>123/AGT/2026</SoftwareValidationNumber>");
    expect(xml).toContain("<MasterFiles>");
    expect(xml).toContain("<Customer>");
    expect(xml).toContain("<Product>");
    expect(xml).toContain("<TaxTable>");
    expect(xml).toContain("<Hash>HASH_SAMPLE_123</Hash>");
    expect(xml).toContain("<HashControl>W9K2</HashControl>");
    expect(xml).toContain("<TaxExemptionCode>M02</TaxExemptionCode>");
    expect(xml).toContain("<TotalDebit>100.00</TotalDebit>");
    expect(xml).toContain("<TotalCredit>100.00</TotalCredit>");
  });
});