-- PizzaCore: cadastro de pizzaria do zero + cardápio por loja.
-- Uma conta de dono tem uma loja nesta versão simples. No primeiro acesso,
-- create_my_storefront() cria a loja vinculada ao usuário logado e já
-- cadastra um cardápio inicial editável.

create unique index if not exists storefronts_owner_uidx
    on public.storefronts(owner_id);
create unique index if not exists storefronts_id_owner_uidx
    on public.storefronts(id, owner_id);

create table if not exists public.storefront_menu_items (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    storefront_id uuid not null,
    name text not null check (length(trim(name)) between 1 and 120),
    description text not null default '' check (length(description) <= 300),
    category text not null default 'salgada'
        check (category in ('salgada', 'vegetariana', 'doce')),
    base_price numeric(10,2) not null check (base_price >= 0 and base_price <= 1000),
    emoji text not null default '🍕' check (length(emoji) <= 16),
    active boolean not null default true,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    foreign key (storefront_id, owner_id)
        references public.storefronts(id, owner_id) on delete cascade
);

create table if not exists public.storefront_extras (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    storefront_id uuid not null,
    name text not null check (length(trim(name)) between 1 and 120),
    price numeric(10,2) not null check (price >= 0 and price <= 1000),
    active boolean not null default true,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    foreign key (storefront_id, owner_id)
        references public.storefronts(id, owner_id) on delete cascade
);

create unique index if not exists storefront_menu_items_store_name_uidx
    on public.storefront_menu_items(storefront_id, lower(name));
create unique index if not exists storefront_extras_store_name_uidx
    on public.storefront_extras(storefront_id, lower(name));
create index if not exists storefront_menu_items_store_active_idx
    on public.storefront_menu_items(storefront_id, active, sort_order);
create index if not exists storefront_extras_store_active_idx
    on public.storefront_extras(storefront_id, active, sort_order);

alter table public.storefront_menu_items enable row level security;
alter table public.storefront_extras enable row level security;

drop policy if exists storefront_menu_items_owner_all on public.storefront_menu_items;
create policy storefront_menu_items_owner_all
    on public.storefront_menu_items
    for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

drop policy if exists storefront_extras_owner_all on public.storefront_extras;
create policy storefront_extras_owner_all
    on public.storefront_extras
    for all to authenticated
    using (owner_id = auth.uid())
    with check (owner_id = auth.uid());

revoke all on public.storefront_menu_items from anon;
revoke all on public.storefront_extras from anon;
grant select, insert, update, delete on public.storefront_menu_items to authenticated;
grant select, insert, update, delete on public.storefront_extras to authenticated;

drop trigger if exists storefront_menu_items_set_updated_at on public.storefront_menu_items;
create trigger storefront_menu_items_set_updated_at
    before update on public.storefront_menu_items
    for each row execute function public.set_updated_at();

drop trigger if exists storefront_extras_set_updated_at on public.storefront_extras;
create trigger storefront_extras_set_updated_at
    before update on public.storefront_extras
    for each row execute function public.set_updated_at();

create or replace function public.seed_storefront_menu(
    p_storefront_id uuid,
    p_owner_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    insert into public.storefront_menu_items (
        owner_id, storefront_id, name, description, category, base_price, emoji, sort_order
    ) values
        (p_owner_id, p_storefront_id, 'Pepperoni Core', 'Pepperoni, muçarela, molho de tomate e orégano.', 'salgada', 59.90, '🍕', 10),
        (p_owner_id, p_storefront_id, 'Calabresa', 'Calabresa fatiada, muçarela, cebola e orégano.', 'salgada', 49.90, '🍕', 20),
        (p_owner_id, p_storefront_id, 'Portuguesa', 'Presunto, muçarela, ovo, cebola, ervilha e azeitonas.', 'salgada', 52.90, '🍕', 30),
        (p_owner_id, p_storefront_id, 'Frango com Catupiry', 'Frango desfiado, Catupiry, muçarela e orégano.', 'salgada', 54.90, '🍕', 40),
        (p_owner_id, p_storefront_id, 'Margherita', 'Molho de tomate, muçarela, tomate e manjericão.', 'vegetariana', 44.90, '🌿', 50),
        (p_owner_id, p_storefront_id, 'Quatro Queijos', 'Muçarela, parmesão, provolone e Catupiry.', 'vegetariana', 54.90, '🧀', 60),
        (p_owner_id, p_storefront_id, 'Chocolate', 'Chocolate cremoso e granulado.', 'doce', 39.90, '🍫', 70)
    on conflict (storefront_id, lower(name)) do nothing;

    insert into public.storefront_extras (
        owner_id, storefront_id, name, price, sort_order
    ) values
        (p_owner_id, p_storefront_id, 'Borda de Catupiry', 8.00, 10),
        (p_owner_id, p_storefront_id, 'Queijo extra', 7.00, 20),
        (p_owner_id, p_storefront_id, 'Refrigerante 2L', 12.00, 30)
    on conflict (storefront_id, lower(name)) do nothing;
end;
$$;

revoke all on function public.seed_storefront_menu(uuid, uuid) from public, anon, authenticated;

-- Cardápio inicial da loja que já existia.
select public.seed_storefront_menu(id, owner_id)
from public.storefronts
where slug = 'pizzacore-sp';

create or replace function public.normalize_storefront_whatsapp(p_whatsapp text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
    v_digits text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
begin
    if length(v_digits) in (10, 11) then
        v_digits := '55' || v_digits;
    end if;
    if length(v_digits) not in (12, 13) or left(v_digits, 2) <> '55' then
        raise exception 'WhatsApp inválido. Informe DDD + número.' using errcode = 'P0001';
    end if;
    return v_digits;
end;
$$;

revoke all on function public.normalize_storefront_whatsapp(text) from public, anon, authenticated;

create or replace function public.validate_storefront_input(
    p_name text,
    p_slug text,
    p_delivery_fee numeric,
    p_free_delivery_threshold numeric
)
returns table (name text, slug text)
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
    v_name text := trim(coalesce(p_name, ''));
    v_slug text := lower(trim(coalesce(p_slug, '')));
begin
    if length(v_name) < 2 or length(v_name) > 80 then
        raise exception 'Nome da pizzaria inválido' using errcode = 'P0001';
    end if;
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) < 3 or length(v_slug) > 50 then
        raise exception 'Link da loja inválido. Use letras minúsculas, números e hífens.' using errcode = 'P0001';
    end if;
    if v_slug in ('admin', 'api', 'app', 'dashboard', 'login', 'loja', 'signup', 'www') then
        raise exception 'Esse link é reservado. Escolha outro.' using errcode = 'P0001';
    end if;
    if p_delivery_fee is null or p_delivery_fee < 0 or p_delivery_fee > 100 then
        raise exception 'Taxa de entrega inválida' using errcode = 'P0001';
    end if;
    if p_free_delivery_threshold is null or p_free_delivery_threshold < 0 or p_free_delivery_threshold > 1000 then
        raise exception 'Valor para entrega grátis inválido' using errcode = 'P0001';
    end if;
    return query select v_name, v_slug;
end;
$$;

revoke all on function public.validate_storefront_input(text, text, numeric, numeric)
    from public, anon, authenticated;

create or replace function public.check_storefront_slug(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select auth.uid() is not null
       and lower(trim(coalesce(p_slug, ''))) ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       and not exists (
           select 1 from public.storefronts
           where slug = lower(trim(coalesce(p_slug, '')))
             and owner_id <> auth.uid()
       );
$$;

create or replace function public.create_my_storefront(
    p_name text,
    p_slug text,
    p_whatsapp text,
    p_delivery_fee numeric default 7,
    p_free_delivery_threshold numeric default 80
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_owner_id uuid := auth.uid();
    v_input record;
    v_store public.storefronts%rowtype;
begin
    if v_owner_id is null then
        raise exception 'Faça login para criar sua pizzaria' using errcode = '42501';
    end if;

    select * into v_store
    from public.storefronts
    where owner_id = v_owner_id
    limit 1;
    if found then
        return jsonb_build_object('ok', true, 'duplicate', true, 'storefront', to_jsonb(v_store));
    end if;

    select * into v_input
    from public.validate_storefront_input(p_name, p_slug, p_delivery_fee, p_free_delivery_threshold);

    begin
        insert into public.storefronts (
            owner_id, slug, name, whatsapp, active, delivery_fee, free_delivery_threshold
        ) values (
            v_owner_id, v_input.slug, v_input.name,
            public.normalize_storefront_whatsapp(p_whatsapp), true,
            round(p_delivery_fee, 2), round(p_free_delivery_threshold, 2)
        )
        returning * into v_store;
    exception when unique_violation then
        raise exception 'Esse link de loja já está em uso. Escolha outro.' using errcode = 'P0001';
    end;

    perform public.seed_storefront_menu(v_store.id, v_owner_id);
    return jsonb_build_object('ok', true, 'duplicate', false, 'storefront', to_jsonb(v_store));
end;
$$;

create or replace function public.update_my_storefront(
    p_name text,
    p_slug text,
    p_whatsapp text,
    p_delivery_fee numeric,
    p_free_delivery_threshold numeric,
    p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_owner_id uuid := auth.uid();
    v_input record;
    v_store public.storefronts%rowtype;
begin
    if v_owner_id is null then
        raise exception 'Faça login para editar sua pizzaria' using errcode = '42501';
    end if;
    select * into v_input
    from public.validate_storefront_input(p_name, p_slug, p_delivery_fee, p_free_delivery_threshold);

    begin
        update public.storefronts
        set name = v_input.name,
            slug = v_input.slug,
            whatsapp = public.normalize_storefront_whatsapp(p_whatsapp),
            delivery_fee = round(p_delivery_fee, 2),
            free_delivery_threshold = round(p_free_delivery_threshold, 2),
            active = coalesce(p_active, true)
        where owner_id = v_owner_id
        returning * into v_store;
    exception when unique_violation then
        raise exception 'Esse link de loja já está em uso. Escolha outro.' using errcode = 'P0001';
    end;

    if not found then
        raise exception 'Pizzaria ainda não criada' using errcode = 'P0001';
    end if;
    return jsonb_build_object('ok', true, 'storefront', to_jsonb(v_store));
end;
$$;

create or replace function public.get_storefront_public(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_store public.storefronts%rowtype;
    v_menu jsonb;
    v_extras jsonb;
begin
    select * into v_store
    from public.storefronts
    where slug = lower(trim(coalesce(p_slug, '')))
      and active = true
    limit 1;
    if not found then
        return null;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', id,
        'name', name,
        'description', description,
        'category', category,
        'base_price', base_price,
        'emoji', emoji,
        'sort_order', sort_order
    ) order by sort_order, name), '[]'::jsonb)
    into v_menu
    from public.storefront_menu_items
    where storefront_id = v_store.id and owner_id = v_store.owner_id and active = true;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', id,
        'name', name,
        'price', price,
        'sort_order', sort_order
    ) order by sort_order, name), '[]'::jsonb)
    into v_extras
    from public.storefront_extras
    where storefront_id = v_store.id and owner_id = v_store.owner_id and active = true;

    return jsonb_build_object(
        'store', jsonb_build_object(
            'slug', v_store.slug,
            'name', v_store.name,
            'whatsapp', v_store.whatsapp,
            'delivery_fee', v_store.delivery_fee,
            'free_delivery_threshold', v_store.free_delivery_threshold
        ),
        'menu', v_menu,
        'extras', v_extras
    );
end;
$$;

revoke all on function public.check_storefront_slug(text) from public, anon;
revoke all on function public.create_my_storefront(text, text, text, numeric, numeric) from public, anon;
revoke all on function public.update_my_storefront(text, text, text, numeric, numeric, boolean) from public, anon;
revoke all on function public.get_storefront_public(text) from public;
grant execute on function public.check_storefront_slug(text) to authenticated;
grant execute on function public.create_my_storefront(text, text, text, numeric, numeric) to authenticated;
grant execute on function public.update_my_storefront(text, text, text, numeric, numeric, boolean) to authenticated;
grant execute on function public.get_storefront_public(text) to anon, authenticated;

-- Revalida preços pelo cardápio da loja: a página informa o item, mas quem
-- manda no preço é o banco. Isso evita pedido com valor adulterado no navegador.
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
    v_address := trim(coalesce(p_customer ->> 'address', ''));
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
    if v_payment not in ('Pix', 'Cartão na entrega', 'Dinheiro') then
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
            when 'Média' then 0.85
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
        v_store.owner_id, v_name, v_phone, v_address, v_phone,
        jsonb_build_object(
            'phoneId', v_phone, 'name', v_name, 'phone', v_phone,
            'address', v_address, 'source', 'site',
            'createdAt', v_now_iso, 'updatedAt', v_now_iso
        )
    )
    on conflict (owner_id, phone) do update
    set name = excluded.name,
        address = excluded.address,
        external_id = coalesce(public.clients.external_id, excluded.external_id),
        payload = coalesce(public.clients.payload, '{}'::jsonb) || jsonb_build_object(
            'phoneId', v_phone, 'name', v_name, 'phone', v_phone,
            'address', v_address,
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
        'customerAddress', v_address, 'paymentMethod', v_payment,
        'notes', v_notes, 'items', v_items, 'stockApplied', false,
        'createdAt', v_now_iso, 'updatedAt', v_now_iso
    );

    insert into public.orders (
        owner_id, client_id, status, total, payment, notes, stock_applied,
        external_id, payload, source, public_code, customer_name,
        customer_phone, customer_address, payment_method,
        confirmation_status, items, subtotal, delivery_fee
    ) values (
        v_store.owner_id, v_client_id, 'atendimento', round(p_total, 2),
        v_payment, v_notes, false, v_external_id, v_payload, 'site', v_code,
        v_name, v_phone, v_address, v_payment, 'awaiting_whatsapp', v_items,
        v_computed_subtotal, v_expected_delivery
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
