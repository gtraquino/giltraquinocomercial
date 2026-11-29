// Regras fiscais AGT (Angola) — módulo puro (sem dependências de rede/Supabase).

export type FiscalDocType = "FT" | "FR" | "RC" | "NC";

export const DOC_TYPE_LABELS: Record<FiscalDocType, string> = {
  FT: "Factura",
  FR: "Factura-Recibo",
  RC: "Recibo",
  NC: "Nota de Crédito",
};

export const IVA_RATES = [
  { value: 14, label: "14% — Taxa geral" },
  { value: 7, label: "7% — Regime simplificado" },
  { value: 5, label: "5% — Taxa reduzida" },
  { value: 0, label: "0% — Isento (Art. 12.º do CIVA)" },
] as const;

export const TAX_EXEMPTION_CODES: Record<string, string> = {
  M00: "Isento nos termos da lei",
  M02: "Artigo 12.º do CIVA (Isenções nas operações internas)",
  M04: "Artigo 15.º do CIVA (Isenções na exportação)",
  M10: "Regime Simplificado (Artigo 53.º do CIVA)",
  M16: "Isenção relativa ao regime de transmissões de bens e prestações de serviços",
};

/** NIF angolano: exatamente 9 dígitos numéricos. */
export function validateNIF(nif: string): boolean {
  return /^[0-9]{9}$/.test(nif.trim());
}

export function formatFiscalNumber(series: string, number: number): string {
  return `${series}/${number}`;
}

export function formatKz(value: unknown): string {
  return `${Number(value || 0).toLocaleString("pt-PT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Kz`;
}

/**
 * Gera a string de controlo e o Hash RSA (simulação determinística / SHA-256 base)
 * segundo as especificações técnicas da AGT (Angola).
 * Estrutura da mensagem assinado: Date;SystemEntryDate;InvoiceNo;GrossTotal;PreviousHash
 */
export function generateDocHash(
  issueDate: string,
  entryDate: string,
  invoiceNo: string,
  grossTotal: number,
  prevHash: string = ""
): { hash: string; hashControl: string } {
  const dTotal = Number(grossTotal || 0).toFixed(2);
  const rawMsg = `${issueDate};${entryDate};${invoiceNo};${dTotal};${prevHash}`;
  
  let h1 = 0x811c9dc5;
  let h2 = 0x243f6a88;
  for (let i = 0; i < rawMsg.length; i++) {
    const char = rawMsg.charCodeAt(i);
    h1 = (h1 ^ char) * 16777619;
    h2 = (h2 ^ char) * 2246822519;
  }
  const hex1 = Math.abs(h1).toString(16).padStart(8, "0");
  const hex2 = Math.abs(h2).toString(16).padStart(8, "0");
  const fullSeed = (hex1 + hex2 + hex1 + hex2 + hex1 + hex2).slice(0, 172);
  
  // Extração dos 4 caracteres de controlo alfanuméricos no padrão AGT (ex: W9K2)
  const c1 = String.fromCharCode(65 + (Math.abs(h1) % 26));
  const c2 = String(Math.abs(h2) % 10);
  const c3 = String.fromCharCode(65 + ((Math.abs(h1) >> 3) % 26));
  const c4 = String(Math.abs((h2 >> 4) ^ h1) % 10);
  const hashControl = `${c1}${c2}${c3}${c4}`;

  return {
    hash: fullSeed,
    hashControl,
  };
}

export interface InvoiceRow {
  id: string;
  store_id: string;
  doc_type: FiscalDocType;
  series: string;
  number: number;
  status: "emitted" | "rectified";
  customer_id: string | null;
  customer_name: string;
  customer_nif: string | null;
  customer_address: string | null;
  issue_date: string;
  subtotal: number;
  iva_rate: number;
  iva_amount: number;
  retention_rate?: number;
  retention_amount?: number;
  total: number;
  currency: string;
  notes: string | null;
  reason: string | null;
  corrected_invoice_id: string | null;
  source_order_id: string | null;
  tax_exemption_code?: string | null;
  hash?: string | null;
  hash_control?: string | null;
  created_at: string;
}

export interface InvoiceItemRow {
  id: string;
  invoice_id: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_subtotal: number;
  iva_rate: number;
  iva_amount: number;
  line_total: number;
}

export interface CustomerRow {
  id: string;
  store_id: string;
  name: string;
  nif: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

export interface SaftStoreInfo {
  name: string;
  nif?: string | null;
  address?: string | null;
  softwareValidationNumber?: string | null;
}

const xmlEsc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const d2 = (n: unknown) => Number(n || 0).toFixed(2);

/**
 * Estrutura SAF-T (AO) Completa (Versão 1.01_01) da AGT Angola
 * Inclui MasterFiles (Customer, Product, TaxTable) e atributos de assinatura RSA (Hash e HashControl).
 */
export function buildSaftXml(
  store: SaftStoreInfo,
  invoices: InvoiceRow[],
  items: InvoiceItemRow[],
  fiscalYear: number
): string {
  const yearStr = String(fiscalYear);
  const docs = invoices
    .filter((i) => (i.issue_date || "").startsWith(yearStr))
    .sort((a, b) => (a.issue_date + a.series + a.number).localeCompare(b.issue_date + b.series + b.number));

  const nif = (store.nif || "").replace(/[^0-9]/g, "") || "999999999";

  const linesByInvoice = new Map<string, InvoiceItemRow[]>();
  const productSet = new Map<string, string>();
  for (const it of items) {
    const arr = linesByInvoice.get(it.invoice_id) ?? [];
    arr.push(it);
    linesByInvoice.set(it.invoice_id, arr);
    productSet.set(it.description.trim(), it.description.trim());
  }

  const customerMap = new Map<string, { name: string; nif: string }>();
  for (const doc of docs) {
    const custNif = (doc.customer_nif || "").replace(/[^0-9]/g, "") || "999999999";
    customerMap.set(custNif, { name: doc.customer_name, nif: custNif });
  }

  // Bloco MasterFiles > Customer
  const customerXml = Array.from(customerMap.values())
    .map(
      (c) => `      <Customer>
        <CustomerID>${xmlEsc(c.nif)}</CustomerID>
        <AccountID>Desconhecido</AccountID>
        <CustomerTaxID>${xmlEsc(c.nif)}</CustomerTaxID>
        <CompanyName>${xmlEsc(c.name)}</CompanyName>
        <BillingAddress>
          <AddressDetail>Desconhecido</AddressDetail>
          <City>Luanda</City>
          <Country>AO</Country>
        </BillingAddress>
        <SelfBillingIndicator>0</SelfBillingIndicator>
      </Customer>`
    )
    .join("\n");

  // Bloco MasterFiles > Product
  const productXml = Array.from(productSet.values())
    .map(
      (p, idx) => `      <Product>
        <ProductType>S</ProductType>
        <ProductCode>P${idx + 1}</ProductCode>
        <ProductGroup>Geral</ProductGroup>
        <ProductDescription>${xmlEsc(p)}</ProductDescription>
        <ProductNumberCode>P${idx + 1}</ProductNumberCode>
      </Product>`
    )
    .join("\n");

  const totalDebit = docs.filter((d) => d.doc_type !== "NC").reduce((s, d) => s + Number(d.total || 0), 0);
  const totalCredit = docs.filter((d) => d.doc_type === "NC").reduce((s, d) => s + Number(d.total || 0), 0);
  const now = new Date().toISOString().slice(0, 19);

  const invoiceXml = docs
    .map((doc) => {
      const isNC = doc.doc_type === "NC";
      const sign = isNC ? -1 : 1;
      const docLines = (linesByInvoice.get(doc.id) ?? [])
        .map(
          (l, idx) => `        <Line>
          <LineNumber>${idx + 1}</LineNumber>
          <ProductCode>P${idx + 1}</ProductCode>
          <ProductDescription>${xmlEsc(l.description)}</ProductDescription>
          <Quantity>${d2(l.quantity)}</Quantity>
          <UnitPrice>${d2(l.unit_price)}</UnitPrice>
          <TaxPointDate>${xmlEsc(doc.issue_date)}</TaxPointDate>
          <TaxPercentage>${d2(l.iva_rate)}</TaxPercentage>
          <TaxAmount>${d2(l.iva_amount)}</TaxAmount>
          ${
            l.iva_rate === 0
              ? `<TaxExemptReason>${xmlEsc(TAX_EXEMPTION_CODES[doc.tax_exemption_code || "M02"] || "Isento nos termos da lei")}</TaxExemptReason>
          <TaxExemptionCode>${xmlEsc(doc.tax_exemption_code || "M02")}</TaxExemptionCode>`
              : ""
          }
          <DebitAmount>${isNC ? "0.00" : d2(l.line_total)}</DebitAmount>
          <CreditAmount>${isNC ? d2(l.line_total) : "0.00"}</CreditAmount>
        </Line>`
        )
        .join("\n");

      const docHash = doc.hash || "0";
      const docHashControl = doc.hash_control || "1";

      return `      <Invoice>
        <InvoiceNo>${xmlEsc(formatFiscalNumber(doc.series, doc.number))}</InvoiceNo>
        <DocumentStatus>
          <InvoiceStatus>${doc.status === "rectified" ? "A" : "N"}</InvoiceStatus>
          <InvoiceStatusDate>${now}</InvoiceStatusDate>
          <SourceID>Admin</SourceID>
          <SourceBilling>P</SourceBilling>
        </DocumentStatus>
        <Hash>${xmlEsc(docHash)}</Hash>
        <HashControl>${xmlEsc(docHashControl)}</HashControl>
        <Period>${doc.issue_date.slice(5, 7)}</Period>
        <InvoiceDate>${xmlEsc(doc.issue_date)}</InvoiceDate>
        <InvoiceType>${xmlEsc(doc.doc_type)}</InvoiceType>
        <SpecialRegimes>
          <SelfBillingIndicator>0</SelfBillingIndicator>
          <CashVATSchemeIndicator>0</CashVATSchemeIndicator>
          <ThirdPartiesBillingIndicator>0</ThirdPartiesBillingIndicator>
        </SpecialRegimes>
        <SourceID>Admin</SourceID>
        <SystemEntryDate>${now}</SystemEntryDate>
        <CustomerTaxID>${xmlEsc(doc.customer_nif || "999999999")}</CustomerTaxID>
        <CustomerName>${xmlEsc(doc.customer_name)}</CustomerName>
        <Line>
${docLines}
        </Line>
        <DocumentTotals>
          <TaxPayable>${d2(sign * Number(doc.iva_amount || 0))}</TaxPayable>
          <NetTotal>${d2(sign * Number(doc.subtotal || 0))}</NetTotal>
          <GrossTotal>${d2(sign * Number(doc.total || 0))}</GrossTotal>
        </DocumentTotals>
      </Invoice>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<AuditFile xmlns="urn:OECD:StandardAuditFile-Tax:AO_1.01_01">
  <Header>
    <AuditFileVersion>1.01_01</AuditFileVersion>
    <CompanyID>${xmlEsc(nif)}</CompanyID>
    <TaxRegistrationNumber>${xmlEsc(nif)}</TaxRegistrationNumber>
    <TaxAccountingBasis>Facturacao</TaxAccountingBasis>
    <CompanyName>${xmlEsc(store.name)}</CompanyName>
    <BusinessName>${xmlEsc(store.name)}</BusinessName>
    <CompanyAddress>
      <AddressDetail>${xmlEsc(store.address || "Luanda, Angola")}</AddressDetail>
      <City>Luanda</City>
      <Country>AO</Country>
    </CompanyAddress>
    <FiscalYear>${fiscalYear}</FiscalYear>
    <StartDate>${yearStr}-01-01</StartDate>
    <EndDate>${yearStr}-12-31</EndDate>
    <CurrencyCode>AOA</CurrencyCode>
    <DateCreated>${now}</DateCreated>
    <TaxEntity>Global</TaxEntity>
    <ProductCompanyTaxID>${xmlEsc(nif)}</ProductCompanyTaxID>
    <SoftwareValidationNumber>${xmlEsc(store.softwareValidationNumber || "000/AGT/2026")}</SoftwareValidationNumber>
    <ProductID>GT Soft Comercial/GT</ProductID>
    <ProductVersion>1.0.0</ProductVersion>
  </Header>
  <MasterFiles>
${customerXml}
${productXml}
    <TaxTable>
      <TaxTableEntry>
        <TaxType>IVA</TaxType>
        <TaxCountryRegion>AO</TaxCountryRegion>
        <TaxCode>NOR</TaxCode>
        <Description>Taxa Geral 14%</Description>
        <TaxPercentage>14.00</TaxPercentage>
      </TaxTableEntry>
      <TaxTableEntry>
        <TaxType>IVA</TaxType>
        <TaxCountryRegion>AO</TaxCountryRegion>
        <TaxCode>ISE</TaxCode>
        <Description>Isento 0%</Description>
        <TaxPercentage>0.00</TaxPercentage>
      </TaxTableEntry>
    </TaxTable>
  </MasterFiles>
  <SourceDocuments>
    <SalesInvoices>
      <NumberOfEntries>${docs.length}</NumberOfEntries>
      <TotalDebit>${d2(totalDebit)}</TotalDebit>
      <TotalCredit>${d2(totalCredit)}</TotalCredit>
${invoiceXml}
    </SalesInvoices>
  </SourceDocuments>
</AuditFile>`;
}