-- PizzaCore: avatar da pizzaria + fotos reais do cardápio.
-- Bucket público para leitura (a loja é pública), mas escrita isolada:
-- cada dono só grava dentro da pasta {owner_id}/{storefront_id}/...
-- Fotos padrão do cardápio ficam em defaults/menu/ e não são editáveis
-- pelos donos.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'pizzaria-imagens',
    'pizzaria-imagens',
    true,
    5242880,
    array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

alter table public.storefronts
    add column if not exists avatar_url text,
    add column if not exists avatar_path text;

alter table public.storefront_menu_items
    add column if not exists image_url text,
    add column if not exists image_path text;

drop policy if exists pizzaria_imagens_public_read on storage.objects;
create policy pizzaria_imagens_public_read
    on storage.objects
    for select to anon, authenticated
    using (bucket_id = 'pizzaria-imagens');

drop policy if exists pizzaria_imagens_owner_insert on storage.objects;
create policy pizzaria_imagens_owner_insert
    on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'pizzaria-imagens'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists pizzaria_imagens_owner_update on storage.objects;
create policy pizzaria_imagens_owner_update
    on storage.objects
    for update to authenticated
    using (
        bucket_id = 'pizzaria-imagens'
        and (storage.foldername(name))[1] = auth.uid()::text
    )
    with check (
        bucket_id = 'pizzaria-imagens'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists pizzaria_imagens_owner_delete on storage.objects;
create policy pizzaria_imagens_owner_delete
    on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'pizzaria-imagens'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

create or replace function public.default_menu_image_url(p_name text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
    select case lower(trim(coalesce(p_name, '')))
        when 'pepperoni core' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/pepperoni.jpg'
        when 'calabresa' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/calabresa.jpg'
        when 'portuguesa' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/portuguesa.jpg'
        when 'frango com catupiry' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/frango-catupiry.jpg'
        when 'margherita' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/margherita.jpg'
        when 'quatro queijos' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/quatro-queijos.jpg'
        when 'chocolate' then 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/chocolate.jpg'
        else 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/pepperoni.jpg'
    end;
$$;

revoke all on function public.default_menu_image_url(text) from public, anon, authenticated;

-- Itens existentes ganham a foto real correspondente, sem recriar sabores
-- que o dono excluiu e sem sobrescrever foto personalizada.
update public.storefront_menu_items
set image_url = public.default_menu_image_url(name)
where image_url is null or trim(image_url) = '';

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
        owner_id, storefront_id, name, description, category, base_price, emoji, image_url, sort_order
    ) values
        (p_owner_id, p_storefront_id, 'Pepperoni Core', 'Pepperoni, muçarela, molho de tomate e orégano.', 'salgada', 59.90, '🍕', public.default_menu_image_url('Pepperoni Core'), 10),
        (p_owner_id, p_storefront_id, 'Calabresa', 'Calabresa fatiada, muçarela, cebola e orégano.', 'salgada', 49.90, '🍕', public.default_menu_image_url('Calabresa'), 20),
        (p_owner_id, p_storefront_id, 'Portuguesa', 'Presunto, muçarela, ovo, cebola, ervilha e azeitonas.', 'salgada', 52.90, '🍕', public.default_menu_image_url('Portuguesa'), 30),
        (p_owner_id, p_storefront_id, 'Frango com Catupiry', 'Frango desfiado, Catupiry, muçarela e orégano.', 'salgada', 54.90, '🍕', public.default_menu_image_url('Frango com Catupiry'), 40),
        (p_owner_id, p_storefront_id, 'Margherita', 'Molho de tomate, muçarela, tomate e manjericão.', 'vegetariana', 44.90, '🌿', public.default_menu_image_url('Margherita'), 50),
        (p_owner_id, p_storefront_id, 'Quatro Queijos', 'Muçarela, parmesão, provolone e Catupiry.', 'vegetariana', 54.90, '🧀', public.default_menu_image_url('Quatro Queijos'), 60),
        (p_owner_id, p_storefront_id, 'Chocolate', 'Chocolate cremoso e granulado.', 'doce', 39.90, '🍫', public.default_menu_image_url('Chocolate'), 70)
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
        'image_url', coalesce(nullif(trim(image_url), ''), public.default_menu_image_url(name)),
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
            'avatar_url', v_store.avatar_url,
            'whatsapp', v_store.whatsapp,
            'delivery_fee', v_store.delivery_fee,
            'free_delivery_threshold', v_store.free_delivery_threshold
        ),
        'menu', v_menu,
        'extras', v_extras
    );
end;
$$;

revoke all on function public.get_storefront_public(text) from public;
grant execute on function public.get_storefront_public(text) to anon, authenticated;

-- Tamanhos da loja: somente Broto e Grande.
do $$
declare
    v_definition text;
begin
    select pg_get_functiondef(p.oid) into v_definition
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_storefront_order'
    limit 1;

    v_definition := replace(
        v_definition,
        E'            when ''Média'' then 0.85\n',
        ''
    );
    execute v_definition;
end;
$$;

revoke all on function public.create_storefront_order(
    text, text, jsonb, jsonb, text, text, numeric, numeric, numeric
) from public;
grant execute on function public.create_storefront_order(
    text, text, jsonb, jsonb, text, text, numeric, numeric, numeric
) to anon, authenticated;
