-- PizzaCore: exclusão segura da própria conta.
-- O cliente precisa remover primeiro os arquivos personalizados do bucket;
-- esta função recusa a exclusão se ainda houver imagem do dono no Storage.
-- Ao apagar auth.users, as FKs ON DELETE CASCADE removem loja, cardápio,
-- clientes, pedidos, receitas, estoque e funcionários daquele dono.

create or replace function public.delete_my_account(p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_issued_at bigint;
    v_deleted integer;
begin
    if v_user_id is null then
        raise exception 'Sessão inválida. Entre novamente para excluir a conta.';
    end if;

    if coalesce(p_confirmation, '') <> 'EXCLUIR' then
        raise exception 'Confirmação inválida.';
    end if;

    -- Exige autenticação recente. A tela confirma a senha novamente antes
    -- de chamar esta função, renovando o token de acesso.
    begin
        v_issued_at := nullif(auth.jwt() ->> 'iat', '')::bigint;
    exception when others then
        v_issued_at := null;
    end;
    if v_issued_at is null
       or v_issued_at < extract(epoch from now())::bigint - 900
       or v_issued_at > extract(epoch from now())::bigint + 300 then
        raise exception 'Confirme sua senha novamente antes de excluir a conta.';
    end if;

    if exists (
        select 1
        from storage.objects
        where bucket_id = 'pizzaria-imagens'
          and name like v_user_id::text || '/%'
    ) then
        raise exception 'Ainda existem imagens da pizzaria para remover.';
    end if;

    delete from auth.users where id = v_user_id;
    get diagnostics v_deleted = row_count;
    if v_deleted <> 1 then
        raise exception 'Conta não encontrada.';
    end if;

    return jsonb_build_object('ok', true, 'deleted_user_id', v_user_id);
end;
$$;

revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;
