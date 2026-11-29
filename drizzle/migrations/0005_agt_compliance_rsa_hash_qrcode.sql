-- Migration 0005: AGT Compliance (RSA Hash, Control Code, Tax Exemption, Retention, QR Code Support)

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS hash text,
  ADD COLUMN IF NOT EXISTS hash_control text,
  ADD COLUMN IF NOT EXISTS tax_exemption_code text,
  ADD COLUMN IF NOT EXISTS retention_rate numeric not null default 0,
  ADD COLUMN IF NOT EXISTS retention_amount numeric not null default 0;

CREATE OR REPLACE FUNCTION public.create_invoice(
  p_store_id uuid,
  p_doc_type text,
  p_customer_name text,
  p_customer_nif text DEFAULT NULL,
  p_customer_address text DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_iva_rate numeric DEFAULT 14,
  p_notes text DEFAULT NULL,
  p_issue_date date DEFAULT CURRENT_DATE,
  p_reason text DEFAULT NULL,
  p_corrected_invoice_id uuid DEFAULT NULL,
  p_source_order_id uuid DEFAULT NULL,
  p_tax_exemption_code text DEFAULT NULL,
  p_retention_rate numeric DEFAULT 0,
  p_hash text DEFAULT NULL,
  p_hash_control text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_number integer;
  v_series_key text;
  v_series text;
  v_invoice_id uuid;
  v_subtotal numeric := 0;
  v_iva_amount numeric := 0;
  v_retention_amount numeric := 0;
  v_total numeric := 0;
  v_item jsonb;
  v_line_sub numeric;
  v_line_iva numeric;
  v_year integer;
  v_desc text;
  v_qty numeric;
  v_price numeric;
  v_clean_exemption text;
BEGIN
  IF NOT (has_role(auth.uid(), 'admin'::app_role) OR is_store_manager(auth.uid(), p_store_id)) THEN
    RAISE EXCEPTION 'Sem permissao para emitir documentos fiscais nesta loja.' USING ERRCODE = '42501';
  END IF;

  IF p_doc_type NOT IN ('FT','FR','RC','NC') THEN
    RAISE EXCEPTION 'Tipo de documento invalido.';
  END IF;

  IF p_customer_nif IS NOT NULL AND btrim(p_customer_nif) <> '' AND p_customer_nif !~ '^[0-9]{9}$' THEN
    RAISE EXCEPTION 'NIF invalido: o NIF angolano deve ter exatamente 9 digitos.';
  END IF;

  IF p_customer_name IS NULL OR length(btrim(p_customer_name)) < 1 OR length(btrim(p_customer_name)) > 200 THEN
    RAISE EXCEPTION 'Nome do cliente obrigatorio (1-200 caracteres).';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 500 THEN
    RAISE EXCEPTION 'O documento deve ter entre 1 e 500 linhas.';
  END IF;

  IF p_iva_rate NOT IN (0,2,5,7,14) THEN
    RAISE EXCEPTION 'Taxa de IVA nao permitida.';
  END IF;

  -- Regra AGT: IVA 0% exige codigo de isencao
  v_clean_exemption := nullif(btrim(coalesce(p_tax_exemption_code, '')), '');
  IF p_iva_rate = 0 AND v_clean_exemption IS NULL THEN
    RAISE EXCEPTION 'Documentos com taxa de IVA a 0% exigem o codigo de motivo de isencao AGT (ex: M02, M04, M10).';
  END IF;

  IF p_retention_rate IS NULL OR p_retention_rate < 0 OR p_retention_rate > 30 THEN
    RAISE EXCEPTION 'Taxa de retencao na fonte invalida (deve estar entre 0% e 30%).';
  END IF;

  IF p_issue_date > CURRENT_DATE THEN
    RAISE EXCEPTION 'A data de emissao nao pode ser futura.';
  END IF;

  -- Validar linhas antes de incrementar contador
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_desc := btrim(coalesce(v_item->>'description',''));
    v_qty := (v_item->>'quantity')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    IF v_desc IS NULL OR length(v_desc) < 1 OR length(v_desc) > 500 THEN
      RAISE EXCEPTION 'Todas as linhas exigem uma descricao (1-500 caracteres).';
    END IF;
    IF v_qty IS NULL OR v_qty <= 0 OR v_qty > 1000000 THEN
      RAISE EXCEPTION 'Quantidade invalida numa das linhas.';
    END IF;
    IF v_price IS NULL OR v_price < 0 OR v_price > 100000000 THEN
      RAISE EXCEPTION 'Preco unitario invalido numa das linhas.';
    END IF;
    v_line_sub := round(v_qty * v_price, 2);
    v_subtotal := v_subtotal + v_line_sub;
  END LOOP;

  -- Regras da Nota de Credito
  IF p_doc_type = 'NC' THEN
    IF p_reason IS NULL OR length(btrim(p_reason)) < 5 THEN
      RAISE EXCEPTION 'A Nota de Credito exige o motivo da rectificacao (minimo 5 caracteres).';
    END IF;
    IF p_corrected_invoice_id IS NULL THEN
      RAISE EXCEPTION 'A Nota de Credito deve referenciar o documento original.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = p_corrected_invoice_id AND i.store_id = p_store_id AND i.doc_type IN ('FT','FR')
    ) THEN
      RAISE EXCEPTION 'Documento original invalido para rectificacao.';
    END IF;
  END IF;

  v_year := extract(year from p_issue_date)::int;
  v_series := p_doc_type || ' ' || v_year;
  v_series_key := p_doc_type || '-' || v_year;

  INSERT INTO public.invoice_sequences (store_id, series_key, next_number)
  VALUES (p_store_id, v_series_key, 1)
  ON CONFLICT (store_id, series_key) DO NOTHING;

  SELECT next_number INTO v_number
  FROM public.invoice_sequences
  WHERE store_id = p_store_id AND series_key = v_series_key
  FOR UPDATE;

  UPDATE public.invoice_sequences
  SET next_number = v_number + 1
  WHERE store_id = p_store_id AND series_key = v_series_key;

  v_iva_amount := round(v_subtotal * p_iva_rate / 100.0, 2);
  v_retention_amount := round(v_subtotal * p_retention_rate / 100.0, 2);
  v_total := v_subtotal + v_iva_amount - v_retention_amount;

  INSERT INTO public.invoices (
    store_id, doc_type, series, number, customer_id, customer_name, customer_nif,
    customer_address, issue_date, iva_rate, notes, reason, corrected_invoice_id,
    source_order_id, created_by, subtotal, iva_amount, retention_rate, retention_amount,
    total, tax_exemption_code, hash, hash_control
  ) VALUES (
    p_store_id, p_doc_type, v_series, v_number, p_customer_id, btrim(p_customer_name),
    nullif(btrim(coalesce(p_customer_nif,'')), ''), nullif(btrim(coalesce(p_customer_address,'')), ''),
    p_issue_date, p_iva_rate, p_notes, nullif(btrim(coalesce(p_reason,'')), ''),
    p_corrected_invoice_id, p_source_order_id, auth.uid(), v_subtotal, v_iva_amount,
    p_retention_rate, v_retention_amount, v_total, v_clean_exemption,
    nullif(btrim(coalesce(p_hash,'')), ''), nullif(btrim(coalesce(p_hash_control,'')), '')
  )
  RETURNING id INTO v_invoice_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_desc := btrim(coalesce(v_item->>'description',''));
    v_qty := (v_item->>'quantity')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    v_line_sub := round(v_qty * v_price, 2);
    v_line_iva := round(v_line_sub * p_iva_rate / 100.0, 2);
    INSERT INTO public.invoice_items
      (invoice_id, description, quantity, unit_price, line_subtotal, iva_rate, iva_amount, line_total)
    VALUES
      (v_invoice_id, v_desc, v_qty, v_price, v_line_sub, p_iva_rate, v_line_iva, v_line_sub + v_line_iva);
  END LOOP;

  IF p_doc_type = 'NC' THEN
    UPDATE public.invoices SET status = 'rectified' WHERE id = p_corrected_invoice_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_invoice_id, 'doc_type', p_doc_type, 'series', v_series, 'number', v_number,
    'subtotal', v_subtotal, 'iva_rate', p_iva_rate, 'iva_amount', v_iva_amount,
    'retention_rate', p_retention_rate, 'retention_amount', v_retention_amount,
    'total', v_total, 'hash_control', p_hash_control, 'tax_exemption_code', v_clean_exemption
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_invoice(uuid, text, text, text, text, uuid, jsonb, numeric, text, date, text, uuid, uuid, text, numeric, text, text) TO authenticated;
