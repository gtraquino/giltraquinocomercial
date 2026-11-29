-- Migration: Add Restaurante Empório store, products, and dedicated manager account

DO $$
DECLARE
  v_store_id uuid;
  v_admin_user_id uuid;
  v_mgr_user_id uuid;
  v_mgr_email text := 'gestor.emporio@gtsoftcomercial.com';
  v_mgr_password text := 'Emporio123!';
  v_hashed_pwd text;
BEGIN
  -- 1. Obter utilizador admin
  SELECT id INTO v_admin_user_id FROM auth.users WHERE lower(email) = 'g.traquino66@gmail.com' LIMIT 1;

  -- 2. Criar ou obter a loja Restaurante Empório
  SELECT id INTO v_store_id FROM public.stores WHERE lower(name) LIKE '%restaurante emp%rio%' OR lower(name) LIKE '%emp%rio%' LIMIT 1;

  IF v_store_id IS NULL THEN
    INSERT INTO public.stores (name, type, currency, whatsapp, primary_color, accent_color, address, created_by)
    VALUES (
      'Restaurante Empório',
      'restaurante',
      'Kz',
      '244923305777',
      '24 80% 40%',
      '38 92% 50%',
      'Avenida 4 de Fevereiro, Luanda, Angola',
      v_admin_user_id
    )
    RETURNING id INTO v_store_id;
  ELSE
    UPDATE public.stores
    SET type = 'restaurante', currency = 'Kz'
    WHERE id = v_store_id;
  END IF;

  -- 3. Criar conta de gestor dedicada para o Restaurante Empório (gestor.emporio@gtsoftcomercial.com)
  SELECT id INTO v_mgr_user_id FROM auth.users WHERE lower(email) = v_mgr_email LIMIT 1;
  v_hashed_pwd := extensions.crypt(v_mgr_password, extensions.gen_salt('bf'));

  IF v_mgr_user_id IS NULL THEN
    v_mgr_user_id := gen_random_uuid();
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, role, aud, created_at, updated_at
    ) VALUES (
      v_mgr_user_id, '00000000-0000-0000-0000-000000000000', v_mgr_email, v_hashed_pwd, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated', now(), now()
    );

    INSERT INTO auth.identities (
      id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      v_mgr_user_id::text, v_mgr_user_id, jsonb_build_object('sub', v_mgr_user_id::text, 'email', v_mgr_email),
      'email', now(), now(), now()
    );
  ELSE
    UPDATE auth.users
    SET encrypted_password = v_hashed_pwd, email_confirmed_at = COALESCE(email_confirmed_at, now())
    WHERE id = v_mgr_user_id;
  END IF;

  -- Associar o gestor dedicado e o admin à loja
  INSERT INTO public.store_managers (user_id, store_id)
  VALUES (v_mgr_user_id, v_store_id)
  ON CONFLICT (user_id, store_id) DO NOTHING;

  IF v_admin_user_id IS NOT NULL THEN
    INSERT INTO public.store_managers (user_id, store_id)
    VALUES (v_admin_user_id, v_store_id)
    ON CONFLICT (user_id, store_id) DO NOTHING;
  END IF;

  -- 4. Inserir os 6 Pratos do Restaurante Empório
  INSERT INTO public.products (store_id, name, description, price, category, image_url, in_stock)
  VALUES
    (
      v_store_id,
      'Moqueca de Peixe e Camarão à Moda do Empório',
      'Peixe fresco da costa angolana com camarão, leite de coco, azeite de dendê, acompanhado de pirão e arroz branco. [STOCK:unlimited]',
      22500.00,
      'Pratos Principais',
      'https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?w=800&auto=format&fit=crop&q=80',
      true
    ),
    (
      v_store_id,
      'Bife à Portuguesa com Ovo a Cavalo',
      'Bife de lombo tenro salteado em molho de alho e vinho, servido com batatas fritas e ovo a cavalo. [STOCK:unlimited]',
      18000.00,
      'Carnes',
      'https://images.unsplash.com/photo-1600891964092-4316c288032e?w=800&auto=format&fit=crop&q=80',
      true
    ),
    (
      v_store_id,
      'Caldeirada de Cabrito Tradicional',
      'Cabrito tenro estufado lentamente com batatas, pimentos e aromáticas regionais. [STOCK:unlimited]',
      16500.00,
      'Pratos Tradicionais',
      'https://images.unsplash.com/photo-1544025162-d76694265947?w=800&auto=format&fit=crop&q=80',
      true
    ),
    (
      v_store_id,
      'Arroz de Mariscos Especial Empório',
      'Arroz malandrinho de marisco variado com camarão, polvo, ameijoa e lagostim. [STOCK:unlimited]',
      24900.00,
      'Especialidades do Chef',
      'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=800&auto=format&fit=crop&q=80',
      true
    ),
    (
      v_store_id,
      'Frango do Guia Grelhado na Brasa',
      'Frango do campo grelhado com piripiri da casa, batata frita estaladiça e salada mista. [STOCK:unlimited]',
      9500.00,
      'Grelhados',
      'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?w=800&auto=format&fit=crop&q=80',
      true
    ),
    (
      v_store_id,
      'Mousse de Manga e Fruta da Época',
      'Mousse cremosa de manga natural angolana com topping de maracujá fresco. [STOCK:unlimited]',
      9000.00,
      'Sobremesas',
      'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=800&auto=format&fit=crop&q=80',
      true
    );

END $$;
