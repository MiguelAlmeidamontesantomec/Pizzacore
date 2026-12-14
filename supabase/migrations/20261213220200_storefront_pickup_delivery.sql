-- Fluxo por etapas da loja: entrega ou retirada no balcão.
-- Retirada não exige endereço, não cobra taxa e tem estimativa de 20 min.
-- Entrega mantém endereço estruturado/CEP e estimativa de 30 a 45 min.

alter table public.orders
    add column if not exists fulfillment_type text not null default 'delivery',
    add column if not exists estimated_time text;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'orders_fulfillment_type_check'
          and conrelid = 'public.orders'::regclass
    ) then
        alter table public.orders
            add constraint orders_fulfillment_type_check
            check (fulfillment_type in ('delivery', 'pickup'));
    end if;
end;
$$;

create or replace function public.create_storefront_order(
    p_slug text,
    p_idempotency_key text,
    p_customer jsonb,
    p_items jsonb,
    p_payment_method text,
    p_notes text,
    p_subtotal numeric,
    p_delivery_fee numeric,
    p_total numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_store public.storefronts%rowtype;
    v_existing public.orders%rowtype;
    v_client_id uuid;
    v_order_id uuid;
    v_code text;
    v_external_id text;
    v_name text;
    v_phone text;
    v_address text;
    v_cep text;
    v_street text;
    v_number text;
    v_complement text;
    v_neighborhood text;
    v_city text;
    v_state text;
    v_address_details jsonb;
    v_client_address text;
    v_fulfillment_type text;
    v_estimated_time text;
    v_payment text;
    v_notes text;
    v_items jsonb := '[]'::jsonb;
    v_item jsonb;
    v_menu_item public.storefront_menu_items%rowtype;
    v_menu_item_id uuid;
    v_item_name text;
    v_item_size text;
    v_size_factor numeric;
    v_item_extras jsonb;
    v_extra_names jsonb;
    v_extras_total numeric;
    v_item_qty integer;
    v_client_unit_price numeric;
    v_item_price numeric;
    v_computed_subtotal numeric := 0;
    v_expected_delivery numeric;
    v_total_qty integer := 0;
    v_title text;
    v_now timestamptz := now();
    v_now_iso text;
    v_payload jsonb;
    v_recent_store_orders integer;
    v_recent_phone_orders integer;
begin
    select * into v_store
    from public.storefronts
    where slug = lower(trim(coalesce(p_slug, '')))
      and active = true
    limit 1;
    if not found then
        raise exception 'Loja não encontrada ou inativa' using errcode = 'P0001';
    end if;

    if coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9_-]{16,80}$' then
        raise exception 'Chave do pedido inválida' using errcode = 'P0001';
    end if;
    v_external_id := 'site:' || p_idempotency_key;

    select * into v_existing
    from public.orders
    where owner_id = v_store.owner_id and external_id = v_external_id
    limit 1;
    if found then
        return jsonb_build_object(
            'ok', true, 'duplicate', true, 'code', v_existing.public_code,
            'order_id', v_existing.id, 'status', v_existing.status,
            'confirmation_status', v_existing.confirmation_status,
            'store_name', v_store.name, 'whatsapp', v_store.whatsapp
        );
    end if;

    if p_customer is null or jsonb_typeof(p_customer) <> 'object' then
        raise exception 'Dados do cliente inválidos' using errcode = 'P0001';
    end if;
    v_name := trim(coalesce(p_customer ->> 'name', ''));
    v_phone := regexp_replace(coalesce(p_customer ->> 'phone', ''), '[^0-9]', '', 'g');
    v_cep := regexp_replace(coalesce(p_customer ->> 'cep', ''), '[^0-9]', '', 'g');
    v_street := trim(coalesce(p_customer ->> 'street', ''));
    v_number := trim(coalesce(p_customer ->> 'number', ''));
    v_complement := trim(coalesce(p_customer ->> 'complement', ''));
    v_neighborhood := trim(coalesce(p_customer ->> 'neighborhood', ''));
    v_city := trim(coalesce(p_customer ->> 'city', ''));
    v_state := upper(trim(coalesce(p_customer ->> 'state', '')));
    v_fulfillment_type := lower(trim(coalesce(p_customer ->> 'fulfillment_type', 'delivery')));
    if v_fulfillment_type not in ('delivery', 'pickup') then
        raise exception 'Forma de recebimento inválida' using errcode = 'P0001';
    end if;
    v_estimated_time := case v_fulfillment_type
        when 'pickup' then '20 min'
        else '30 a 45 min'
    end;
    if v_fulfillment_type = 'pickup' then
        v_address := 'Retirada no balcão';
        v_address_details := null;
        v_client_address := null;
    elsif v_cep <> '' or v_street <> '' or v_number <> '' or v_neighborhood <> '' or v_city <> '' or v_state <> '' then
        if length(v_cep) <> 8 then
            raise exception 'CEP inválido' using errcode = 'P0001';
        end if;
        if length(v_street) < 3 or length(v_street) > 160
           or length(v_number) < 1 or length(v_number) > 30
           or length(v_complement) > 100
           or length(v_neighborhood) < 2 or length(v_neighborhood) > 100
           or length(v_city) < 2 or length(v_city) > 100
           or v_state !~ '^[A-Z]{2}$' then
            raise exception 'Endereço incompleto' using errcode = 'P0001';
        end if;
        v_cep := substr(v_cep, 1, 5) || '-' || substr(v_cep, 6, 3);
        v_address := v_street || ', ' || v_number
            || case when v_complement <> '' then ' - ' || v_complement else '' end
            || ' - ' || v_neighborhood || ' - ' || v_city || '/' || v_state
            || ' - CEP ' || v_cep;
        v_client_address := v_address;
        v_address_details := jsonb_build_object(
            'cep', v_cep,
            'street', v_street,
            'number', v_number,
            'complement', nullif(v_complement, ''),
            'neighborhood', v_neighborhood,
            'city', v_city,
            'state', v_state
        );
    else
        -- Compatibilidade com versões antigas da página.
        v_address := trim(coalesce(p_customer ->> 'address', ''));
        v_client_address := v_address;
        v_address_details := null;
    end if;
    v_payment := trim(coalesce(p_payment_method, ''));
    v_notes := nullif(trim(coalesce(p_notes, '')), '');
    if length(v_phone) in (12, 13) and left(v_phone, 2) = '55' then
        v_phone := substr(v_phone, 3);
    end if;
    if length(v_name) < 2 or length(v_name) > 120 then
        raise exception 'Nome inválido' using errcode = 'P0001';
    end if;
    if length(v_phone) not in (10, 11) then
        raise exception 'Telefone inválido' using errcode = 'P0001';
    end if;
    if length(v_address) < 8 or length(v_address) > 300 then
        raise exception 'Endereço inválido' using errcode = 'P0001';
    end if;
    if v_payment not in ('Pix', 'Cartão', 'Cartão na entrega', 'Cartão na retirada', 'Dinheiro') then
        raise exception 'Forma de pagamento inválida' using errcode = 'P0001';
    end if;
    if v_notes is not null and length(v_notes) > 500 then
        raise exception 'Observações muito longas' using errcode = 'P0001';
    end if;
    if p_items is null or jsonb_typeof(p_items) <> 'array'
       or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
        raise exception 'Itens do pedido inválidos' using errcode = 'P0001';
    end if;

    for v_item in select value from jsonb_array_elements(p_items)
    loop
        if jsonb_typeof(v_item) <> 'object' then
            raise exception 'Item do pedido inválido' using errcode = 'P0001';
        end if;
        begin
            v_menu_item_id := (v_item ->> 'menu_item_id')::uuid;
            v_item_qty := (v_item ->> 'quantity')::integer;
            v_client_unit_price := nullif(v_item ->> 'unit_price', '')::numeric;
        exception when others then
            raise exception 'Item, quantidade ou preço inválido' using errcode = 'P0001';
        end;

        select * into v_menu_item
        from public.storefront_menu_items
        where id = v_menu_item_id
          and storefront_id = v_store.id
          and owner_id = v_store.owner_id
          and active = true
        limit 1;
        if not found then
            raise exception 'Item não está mais disponível nesta loja' using errcode = 'P0001';
        end if;

        v_item_name := v_menu_item.name;
        v_item_size := trim(coalesce(v_item ->> 'size', 'Grande'));
        v_size_factor := case v_item_size
            when 'Broto' then 0.65
            when 'Grande' then 1.00
            else null
        end;
        v_item_extras := coalesce(v_item -> 'extras', '[]'::jsonb);

        if v_size_factor is null or jsonb_typeof(v_item_extras) <> 'array'
           or jsonb_array_length(v_item_extras) > 20
           or v_item_qty < 1 or v_item_qty > 50 then
            raise exception 'Item do pedido inválido' using errcode = 'P0001';
        end if;

        select coalesce(jsonb_agg(extra.name order by extra.sort_order, extra.name), '[]'::jsonb),
               coalesce(sum(extra.price), 0)
        into v_extra_names, v_extras_total
        from (
            select distinct lower(trim(value)) as requested_name
            from jsonb_array_elements_text(v_item_extras)
        ) requested
        join public.storefront_extras extra
          on extra.storefront_id = v_store.id
         and extra.owner_id = v_store.owner_id
         and extra.active = true
         and lower(extra.name) = requested.requested_name;

        if jsonb_array_length(v_extra_names) <> (
            select count(distinct lower(trim(value)))
            from jsonb_array_elements_text(v_item_extras)
        ) then
            raise exception 'Adicional não está mais disponível nesta loja' using errcode = 'P0001';
        end if;

        v_item_price := round(v_menu_item.base_price * v_size_factor + v_extras_total, 2);
        if v_client_unit_price is not null and abs(round(v_client_unit_price, 2) - v_item_price) > 0.05 then
            raise exception 'Preço do item mudou. Atualize a página e tente novamente.' using errcode = 'P0001';
        end if;

        v_computed_subtotal := v_computed_subtotal + (v_item_qty * v_item_price);
        v_total_qty := v_total_qty + v_item_qty;
        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'menu_item_id', v_menu_item.id,
            'name', v_item_name,
            'size', v_item_size,
            'extras', v_extra_names,
            'quantity', v_item_qty,
            'unit_price', v_item_price,
            'line_total', round(v_item_qty * v_item_price, 2)
        ));
    end loop;

    v_computed_subtotal := round(v_computed_subtotal, 2);
    v_expected_delivery := case
        when v_fulfillment_type = 'pickup' then 0
        when v_computed_subtotal >= v_store.free_delivery_threshold then 0
        else v_store.delivery_fee
    end;
    if p_subtotal is null or p_delivery_fee is null or p_total is null
       or abs(round(p_subtotal, 2) - v_computed_subtotal) > 0.05
       or abs(round(p_delivery_fee, 2) - v_expected_delivery) > 0.05
       or abs(round(p_total, 2) - round(v_computed_subtotal + v_expected_delivery, 2)) > 0.05
       or p_total <= 0 or p_total > 5000 then
        raise exception 'Valores do pedido inválidos' using errcode = 'P0001';
    end if;

    select count(*) into v_recent_store_orders
    from public.orders
    where owner_id = v_store.owner_id and source = 'site'
      and created_at >= v_now - interval '1 minute';
    select count(*) into v_recent_phone_orders
    from public.orders
    where owner_id = v_store.owner_id and source = 'site'
      and customer_phone = v_phone
      and created_at >= v_now - interval '10 minutes';
    if v_recent_store_orders >= 30 or v_recent_phone_orders >= 10 then
        raise exception 'Muitos pedidos em pouco tempo. Tente novamente em alguns minutos.'
            using errcode = 'P0001';
    end if;

    select string_agg(
        format('%sx %s (%s)', item ->> 'quantity', item ->> 'name', item ->> 'size'), ', '
    ) into v_title
    from jsonb_array_elements(v_items) as item;

    loop
        v_code := 'PC-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
        exit when not exists (
            select 1 from public.orders
            where owner_id = v_store.owner_id and public_code = v_code
        );
    end loop;
    v_now_iso := to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

    insert into public.clients (owner_id, name, phone, address, external_id, payload)
    values (
        v_store.owner_id, v_name, v_phone, v_client_address, v_phone,
        jsonb_build_object(
            'phoneId', v_phone, 'name', v_name, 'phone', v_phone,
            'address', v_client_address, 'addressDetails', v_address_details, 'source', 'site',
            'createdAt', v_now_iso, 'updatedAt', v_now_iso
        )
    )
    on conflict (owner_id, phone) do update
    set name = excluded.name,
        address = coalesce(excluded.address, public.clients.address),
        external_id = coalesce(public.clients.external_id, excluded.external_id),
        payload = coalesce(public.clients.payload, '{}'::jsonb) || jsonb_build_object(
            'phoneId', v_phone, 'name', v_name, 'phone', v_phone,
            'address', coalesce(v_client_address, public.clients.payload ->> 'address', ''), 'addressDetails', coalesce(v_address_details, public.clients.payload -> 'addressDetails'),
            'source', coalesce(public.clients.payload ->> 'source', 'site'),
            'updatedAt', v_now_iso
        )
    returning id into v_client_id;

    v_payload := jsonb_build_object(
        'id', v_external_id, 'code', v_code, 'clientPhoneId', v_phone,
        'title', v_title, 'recipeId', null, 'quantity', v_total_qty,
        'orderValue', round(p_total, 2), 'subtotal', v_computed_subtotal,
        'deliveryFee', v_expected_delivery, 'status', 'atendimento',
        'source', 'site', 'confirmationStatus', 'awaiting_whatsapp',
        'storefrontSlug', v_store.slug, 'storefrontName', v_store.name,
        'customerName', v_name, 'customerPhone', v_phone,
        'customerAddress', v_address, 'customerAddressDetails', v_address_details, 'fulfillmentType', v_fulfillment_type, 'estimatedTime', v_estimated_time, 'paymentMethod', v_payment,
        'notes', v_notes, 'items', v_items, 'stockApplied', false,
        'createdAt', v_now_iso, 'updatedAt', v_now_iso
    );

    insert into public.orders (
        owner_id, client_id, status, total, payment, notes, stock_applied,
        external_id, payload, source, public_code, customer_name,
        customer_phone, customer_address, payment_method,
        confirmation_status, items, subtotal, delivery_fee,
        fulfillment_type, estimated_time
    ) values (
        v_store.owner_id, v_client_id, 'atendimento', round(p_total, 2),
        v_payment, v_notes, false, v_external_id, v_payload, 'site', v_code,
        v_name, v_phone, v_address, v_payment, 'awaiting_whatsapp', v_items,
        v_computed_subtotal, v_expected_delivery, v_fulfillment_type, v_estimated_time
    ) returning id into v_order_id;

    insert into public.order_items (owner_id, order_id, recipe_id, title, quantity, unit_price)
    select v_store.owner_id, v_order_id, null,
           (item ->> 'name') || ' (' || (item ->> 'size') || ')',
           (item ->> 'quantity')::integer,
           (item ->> 'unit_price')::numeric
    from jsonb_array_elements(v_items) as item;

    return jsonb_build_object(
        'ok', true, 'duplicate', false, 'code', v_code, 'order_id', v_order_id,
        'status', 'atendimento', 'confirmation_status', 'awaiting_whatsapp',
        'store_name', v_store.name, 'whatsapp', v_store.whatsapp
    );
end;
$$;

revoke all on function public.create_storefront_order(
    text, text, jsonb, jsonb, text, text, numeric, numeric, numeric
) from public;
grant execute on function public.create_storefront_order(
    text, text, jsonb, jsonb, text, text, numeric, numeric, numeric
) to anon, authenticated;
