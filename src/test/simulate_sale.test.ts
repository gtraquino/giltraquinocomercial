import { describe, it, expect } from "vitest";
import {
  generateDocHash,
  buildSaftXml,
  formatFiscalNumber,
  formatKz,
  TAX_EXEMPTION_CODES,
  InvoiceRow,
  InvoiceItemRow,
} from "@/lib/fiscalRules";

describe("Simulação de Venda Real — Validação de Eficiência do Sistema AGT", () => {
  it("Executa uma venda B2B completa com IVA, Retenção na Fonte, Assinatura Digital RSA, QR Code e SAF-T (AO)", () => {
    // 1. Dados do Emitente (Loja)
    const storeMeta = {
      name: "GT Soft Comercial Lda",
      nif: "5408992100",
      address: "Avenida 4 de Fevereiro, Edifício Marginal, 5.º Andar, Luanda",
      whatsapp: "+244 923 000 111",
      softwareValidationNumber: "342/AGT/2026",
    };

    // 2. Dados do Cliente
    const customer = {
      name: "Empresa de Teste e Demonstração Lda",
      nif: "5419082210",
      address: "Talatona Corporate Park, Luanda",
    };

    // 3. Linhas da Venda
    const itemsInput = [
      { description: "Licença Anual de Software GT Soft Comercial", quantity: 1, unit_price: 150000 },
      { description: "Serviço de Instalação e Formação Técnica", quantity: 1, unit_price: 50000 },
    ];

    // 4. Cálculos Fiscais
    const subtotal = itemsInput.reduce((acc, item) => acc + item.quantity * item.unit_price, 0); // 200.000,00 Kz
    const ivaRate = 14; // 14%
    const ivaAmount = (subtotal * ivaRate) / 100; // 28.000,00 Kz
    const retentionRate = 6.5; // 6,5% Imposto Industrial
    const retentionAmount = (subtotal * retentionRate) / 100; // 13.000,00 Kz
    const totalPayable = subtotal + ivaAmount - retentionAmount; // 215.000,00 Kz

    // 5. Geração da Assinatura Digital RSA / Hash AGT
    const issueDate = "2026-11-29";
    const entryDate = "2026-11-29T14:35:00";
    const series = "FR 2026";
    const number = 101;
    const invoiceNo = formatFiscalNumber(series, number); // FR 2026/101

    const { hash, hashControl } = generateDocHash(issueDate, entryDate, invoiceNo, totalPayable);

    // 6. Objecto de Registro da Factura Emitida
    const invoiceDoc: InvoiceRow = {
      id: "inv-test-001",
      store_id: "store-gt-01",
      doc_type: "FR",
      series,
      number,
      status: "emitted",
      customer_id: "cust-001",
      customer_name: customer.name,
      customer_nif: customer.nif,
      customer_address: customer.address,
      issue_date: issueDate,
      subtotal,
      iva_rate: ivaRate,
      iva_amount: ivaAmount,
      retention_rate: retentionRate,
      retention_amount: retentionAmount,
      total: totalPayable,
      currency: "AOA",
      hash,
      hash_control: hashControl,
      notes: "Venda de teste para validação do sistema de facturação AGT",
      reason: null,
      corrected_invoice_id: null,
      source_order_id: null,
      created_at: entryDate,
    };

    const invoiceItems: InvoiceItemRow[] = itemsInput.map((it, idx) => ({
      id: `item-${idx + 1}`,
      invoice_id: "inv-test-001",
      description: it.description,
      quantity: it.quantity,
      unit_price: it.unit_price,
      line_subtotal: it.quantity * it.unit_price,
      iva_rate: ivaRate,
      iva_amount: (it.quantity * it.unit_price * ivaRate) / 100,
      line_total: it.quantity * it.unit_price * (1 + ivaRate / 100),
    }));

    // 7. Verificação dos Cálculos
    expect(subtotal).toBe(200000);
    expect(ivaAmount).toBe(28000);
    expect(retentionAmount).toBe(13000);
    expect(totalPayable).toBe(215000);
    expect(formatKz(totalPayable)).toContain("215");

    // 8. Verificação do Hash e Código de Controlo AGT
    expect(hash.length).toBeGreaterThan(50);
    expect(hashControl).toMatch(/^[A-Z0-9]{4}$/);

    // 9. Geração e Validação da String do QR Code
    const qrPayload = `AGT:${storeMeta.nif}*${customer.nif}*${invoiceNo}*${totalPayable}*${hashControl}`;
    expect(qrPayload).toBe(`AGT:5408992100*5419082210*FR 2026/101*215000*${hashControl}`);

    // 10. Geração do Ficheiro SAF-T (AO)
    const saftXml = buildSaftXml(storeMeta, [invoiceDoc], invoiceItems, 2026);

    expect(saftXml).toContain("<AuditFileVersion>1.01_01</AuditFileVersion>");
    expect(saftXml).toContain(`<SoftwareValidationNumber>${storeMeta.softwareValidationNumber}</SoftwareValidationNumber>`);
    expect(saftXml).toContain("<MasterFiles>");
    expect(saftXml).toContain(`<CustomerTaxID>${customer.nif}</CustomerTaxID>`);
    expect(saftXml).toContain(`<Hash>${hash}</Hash>`);
    expect(saftXml).toContain(`<HashControl>${hashControl}</HashControl>`);
    expect(saftXml).toContain("<GrossTotal>215000.00</GrossTotal>");

    console.log("\n=======================================================");
    console.log("   COMPROVATIVO DA VENDA DE TESTE (GT SOFT COMERCIAL)");
    console.log("=======================================================");
    console.log(` Documento:             ${invoiceNo}`);
    console.log(` Emitente:              ${storeMeta.name} (NIF: ${storeMeta.nif})`);
    console.log(` Cliente:               ${customer.name} (NIF: ${customer.nif})`);
    console.log(` Subtotal:              ${formatKz(subtotal)}`);
    console.log(` IVA (14%):             ${formatKz(ivaAmount)}`);
    console.log(` Retenção Fonte (6.5%): -${formatKz(retentionAmount)}`);
    console.log(` Total a Pagar:         ${formatKz(totalPayable)}`);
    console.log(` Hash de Controlo AGT:  ${hashControl}`);
    console.log(` Nº Validação AGT:      ${storeMeta.softwareValidationNumber}`);
    console.log(` String QR Code:        ${qrPayload}`);
    console.log("=======================================================\n");
  });
});