-- O avatar identifica a pizzaria somente no dashboard.
-- A página pública do cliente mantém a logo PizzaCore e não recebe avatar_url.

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

