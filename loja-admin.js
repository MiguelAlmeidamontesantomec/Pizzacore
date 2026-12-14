/* --- MINHA PIZZARIA: onboarding, link público e cardápio da loja --- */
(function () {
    'use strict';

    var state = {
        user: null,
        storefront: null,
        menuItems: [],
        extras: [],
        editingMenuItemId: null,
        editingExtraId: null,
        slugTouched: false,
        loaded: false,
        removeMenuPhoto: false
    };

    var IMAGE_BUCKET = 'pizzaria-imagens';
    var DEFAULT_MENU_IMAGE = 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/pepperoni.jpg';

    function $(id) { return document.getElementById(id); }
    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }
    function money(value) {
        return 'R$ ' + Number(value || 0).toFixed(2).replace('.', ',');
    }
    function digits(value) { return String(value || '').replace(/\D/g, ''); }
    function slugify(value) {
        return String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 50);
    }
    function publicStoreUrl(slug) {
        var base = window.location.href.split('#')[0].split('?')[0];
        base = base.replace(/dashboard\.html$/i, '').replace(/\/?$/, '/');
        return base + 'loja.html?loja=' + encodeURIComponent(slug);
    }
    function setMessage(id, message, type) {
        var el = $(id);
        if (!el) return;
        el.textContent = message || '';
        el.className = 'store-message' + (message ? ' show ' + (type || 'info') : '');
    }
    function defaultMenuImage(name) {
        var key = slugify(name);
        var files = {
            'pepperoni-core': 'pepperoni.jpg',
            'calabresa': 'calabresa.jpg',
            'portuguesa': 'portuguesa.jpg',
            'frango-com-catupiry': 'frango-catupiry.jpg',
            'margherita': 'margherita.jpg',
            'quatro-queijos': 'quatro-queijos.jpg',
            'chocolate': 'chocolate.jpg'
        };
        return 'https://mkysdxqdkbhaeqzlmixw.supabase.co/storage/v1/object/public/pizzaria-imagens/defaults/menu/' + (files[key] || 'pepperoni.jpg');
    }
    function validateImageFile(file) {
        if (!file) return 'Escolha uma imagem.';
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            return 'Use uma imagem JPG, PNG ou WebP.';
        }
        if (file.size > 5 * 1024 * 1024) return 'A imagem deve ter no máximo 5 MB.';
        return '';
    }
    async function uploadStoreImage(file, folder) {
        var validation = validateImageFile(file);
        if (validation) throw new Error(validation);
        if (!state.user || !state.storefront) throw new Error('Crie sua pizzaria antes de enviar imagens.');
        var extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
        var path = state.user.id + '/' + state.storefront.id + '/' + folder + '/' +
            Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.' + extension;
        var result = await supabaseClient.storage.from(IMAGE_BUCKET).upload(path, file, {
            cacheControl: '3600',
            contentType: file.type,
            upsert: false
        });
        if (result.error) throw result.error;
        var publicResult = supabaseClient.storage.from(IMAGE_BUCKET).getPublicUrl(path);
        return { path: path, url: publicResult.data.publicUrl };
    }
    async function removeStoredImage(path) {
        if (!path) return;
        await supabaseClient.storage.from(IMAGE_BUCKET).remove([path]);
    }
    function renderAvatar(container, store) {
        if (!container) return;
        if (store && store.avatar_url) {
            container.innerHTML = '<img src="' + escapeHtml(store.avatar_url) + '" alt="Foto da pizzaria">';
        } else {
            container.textContent = '🍕';
        }
    }
    function renderStoreIdentity() {
        renderAvatar($('storeIdentityAvatar'), state.storefront);
        renderAvatar($('storeAvatarPreview'), state.storefront);
        if ($('storeIdentityName')) {
            $('storeIdentityName').textContent = state.storefront ? state.storefront.name : 'Minha pizzaria';
        }
        if ($('storeIdentitySlug')) {
            $('storeIdentitySlug').textContent = state.storefront ? state.storefront.slug : 'Configure sua loja';
        }
        if ($('removeStoreAvatar')) {
            $('removeStoreAvatar').style.display = state.storefront && state.storefront.avatar_url ? 'inline-flex' : 'none';
        }
    }
    async function saveStoreAvatar() {
        if (!state.storefront) return openOnboarding();
        var file = $('storeAvatarFile')?.files?.[0];
        var validation = validateImageFile(file);
        if (validation) return setMessage('settingsStoreMessage', validation, 'error');
        var button = $('saveStoreAvatar');
        button.disabled = true;
        try {
            var uploaded = await uploadStoreImage(file, 'avatar');
            var oldPath = state.storefront.avatar_path;
            var result = await supabaseClient
                .from('storefronts')
                .update({ avatar_url: uploaded.url, avatar_path: uploaded.path })
                .eq('id', state.storefront.id)
                .select('*')
                .single();
            if (result.error) {
                await removeStoredImage(uploaded.path);
                throw result.error;
            }
            state.storefront = result.data;
            if (oldPath && oldPath !== uploaded.path) await removeStoredImage(oldPath);
            $('storeAvatarFile').value = '';
            renderStoreSettings();
            setMessage('settingsStoreMessage', 'Foto da pizzaria atualizada.', 'success');
        } catch (error) {
            setMessage('settingsStoreMessage', error.message || 'Não foi possível enviar a foto.', 'error');
        } finally {
            button.disabled = false;
        }
    }
    async function removeStoreAvatar() {
        if (!state.storefront || !state.storefront.avatar_url) return;
        if (!confirm('Remover a foto da pizzaria?')) return;
        var oldPath = state.storefront.avatar_path;
        var result = await supabaseClient
            .from('storefronts')
            .update({ avatar_url: null, avatar_path: null })
            .eq('id', state.storefront.id)
            .select('*')
            .single();
        if (result.error) return setMessage('settingsStoreMessage', result.error.message, 'error');
        state.storefront = result.data;
        await removeStoredImage(oldPath);
        renderStoreSettings();
        setMessage('settingsStoreMessage', 'Foto da pizzaria removida.', 'success');
    }

    function formValues(prefix) {
        return {
            name: $(prefix + 'StoreName').value.trim(),
            slug: slugify($(prefix + 'StoreSlug').value),
            whatsapp: digits($(prefix + 'StoreWhatsapp').value),
            deliveryFee: Number($(prefix + 'DeliveryFee').value || 0),
            freeThreshold: Number($(prefix + 'FreeThreshold').value || 0)
        };
    }
    function validateStoreValues(values) {
        if (values.name.length < 2) return 'Informe o nome da pizzaria.';
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(values.slug) || values.slug.length < 3) {
            return 'Escolha um link com pelo menos 3 caracteres, usando letras, números e hífens.';
        }
        var phone = values.whatsapp;
        if (phone.length === 10 || phone.length === 11) phone = '55' + phone;
        if (![12, 13].includes(phone.length) || !phone.startsWith('55')) {
            return 'Informe o WhatsApp da pizzaria com DDD.';
        }
        if (!(values.deliveryFee >= 0) || !(values.freeThreshold >= 0)) {
            return 'Confira a taxa de entrega e o valor para entrega grátis.';
        }
        return '';
    }

    async function checkSlug(prefix) {
        var input = $(prefix + 'StoreSlug');
        var hint = $(prefix + 'SlugHint');
        if (!input || !hint) return;
        var slug = slugify(input.value);
        if (input.value !== slug) input.value = slug;
        if (!slug) {
            hint.textContent = 'Esse será o final do link público da sua pizzaria.';
            hint.className = 'store-hint';
            return;
        }
        if (state.storefront && state.storefront.slug === slug) {
            hint.textContent = 'Esse já é o link atual da sua loja.';
            hint.className = 'store-hint ok';
            return;
        }
        hint.textContent = 'Verificando disponibilidade…';
        hint.className = 'store-hint';
        var result = await supabaseClient.rpc('check_storefront_slug', { p_slug: slug });
        if (slugify(input.value) !== slug) return;
        if (result.error) {
            hint.textContent = 'Não consegui verificar agora; tentaremos ao salvar.';
            hint.className = 'store-hint';
        } else if (result.data) {
            hint.textContent = 'Link disponível.';
            hint.className = 'store-hint ok';
        } else {
            hint.textContent = 'Esse link já está em uso ou é inválido.';
            hint.className = 'store-hint error';
        }
    }

    function fillStoreForm(prefix, store) {
        if (!$(prefix + 'StoreName')) return;
        $(prefix + 'StoreName').value = store ? store.name || '' : '';
        $(prefix + 'StoreSlug').value = store ? store.slug || '' : '';
        $(prefix + 'StoreWhatsapp').value = store ? store.whatsapp || '' : '';
        $(prefix + 'DeliveryFee').value = store ? Number(store.delivery_fee || 0).toFixed(2) : '7.00';
        $(prefix + 'FreeThreshold').value = store ? Number(store.free_delivery_threshold || 0).toFixed(2) : '80.00';
        if (prefix === 'settings' && $('settingsStoreActive')) {
            $('settingsStoreActive').checked = store ? !!store.active : true;
        }
    }

    function renderStoreSettings() {
        var empty = $('storeEmptyState');
        var editor = $('storeEditor');
        var linkBox = $('storePublicLinkBox');
        renderStoreIdentity();
        if (!empty || !editor) return;
        if (!state.storefront) {
            empty.style.display = 'block';
            editor.style.display = 'none';
            if (linkBox) linkBox.style.display = 'none';
            return;
        }
        empty.style.display = 'none';
        editor.style.display = 'block';
        fillStoreForm('settings', state.storefront);
        if (linkBox) {
            var url = publicStoreUrl(state.storefront.slug);
            linkBox.style.display = 'flex';
            $('storePublicLink').value = url;
            $('openStoreLink').href = url;
        }
        checkSlug('settings');
    }

    async function loadMenu() {
        if (!state.storefront) {
            state.menuItems = [];
            state.extras = [];
            renderMenuAdmin();
            renderExtrasAdmin();
            return;
        }
        var menuResult = await supabaseClient
            .from('storefront_menu_items')
            .select('*')
            .eq('storefront_id', state.storefront.id)
            .order('sort_order', { ascending: true })
            .order('name', { ascending: true });
        var extrasResult = await supabaseClient
            .from('storefront_extras')
            .select('*')
            .eq('storefront_id', state.storefront.id)
            .order('sort_order', { ascending: true })
            .order('name', { ascending: true });
        if (menuResult.error) throw menuResult.error;
        if (extrasResult.error) throw extrasResult.error;
        state.menuItems = menuResult.data || [];
        state.extras = extrasResult.data || [];
        renderMenuAdmin();
        renderExtrasAdmin();
    }

    async function loadMyStorefront(options) {
        options = options || {};
        var auth = await supabaseClient.auth.getUser();
        state.user = auth && auth.data ? auth.data.user : null;
        if (!state.user) return null;
        var result = await supabaseClient
            .from('storefronts')
            .select('*')
            .eq('owner_id', state.user.id)
            .maybeSingle();
        if (result.error) throw result.error;
        state.storefront = result.data || null;
        state.loaded = true;
        renderStoreSettings();
        await loadMenu();
        if (!state.storefront && options.showOnboarding !== false &&
            sessionStorage.getItem('pizzacore.storeOnboardingSkipped') !== '1') {
            openOnboarding();
        }
        return state.storefront;
    }

    function openOnboarding() {
        var modal = $('storeOnboardingModal');
        if (!modal) return;
        state.slugTouched = false;
        fillStoreForm('onboarding', null);
        setMessage('onboardingStoreMessage', '', 'info');
        modal.classList.add('show');
        setTimeout(function () { $('onboardingStoreName')?.focus(); }, 50);
    }
    function closeOnboarding() {
        $('storeOnboardingModal')?.classList.remove('show');
    }

    async function createStore(event) {
        event.preventDefault();
        var values = formValues('onboarding');
        var validation = validateStoreValues(values);
        if (validation) return setMessage('onboardingStoreMessage', validation, 'error');
        var button = $('createStoreButton');
        button.disabled = true;
        button.textContent = 'Criando sua pizzaria…';
        try {
            var result = await supabaseClient.rpc('create_my_storefront', {
                p_name: values.name,
                p_slug: values.slug,
                p_whatsapp: values.whatsapp,
                p_delivery_fee: values.deliveryFee,
                p_free_delivery_threshold: values.freeThreshold
            });
            if (result.error) throw result.error;
            state.storefront = result.data.storefront;
            sessionStorage.removeItem('pizzacore.storeOnboardingSkipped');
            closeOnboarding();
            renderStoreSettings();
            await loadMenu();
            if (typeof showView === 'function') showView('configuracoes');
            setMessage('settingsStoreMessage', 'Pizzaria criada. Seu link público já está pronto para compartilhar.', 'success');
        } catch (error) {
            setMessage('onboardingStoreMessage', error.message || 'Não foi possível criar a pizzaria.', 'error');
        } finally {
            button.disabled = false;
            button.textContent = 'Criar minha pizzaria';
        }
    }

    async function updateStore(event) {
        event.preventDefault();
        if (!state.storefront) return openOnboarding();
        var values = formValues('settings');
        var validation = validateStoreValues(values);
        if (validation) return setMessage('settingsStoreMessage', validation, 'error');
        var button = $('updateStoreButton');
        button.disabled = true;
        try {
            var result = await supabaseClient.rpc('update_my_storefront', {
                p_name: values.name,
                p_slug: values.slug,
                p_whatsapp: values.whatsapp,
                p_delivery_fee: values.deliveryFee,
                p_free_delivery_threshold: values.freeThreshold,
                p_active: $('settingsStoreActive').checked
            });
            if (result.error) throw result.error;
            state.storefront = result.data.storefront;
            renderStoreSettings();
            setMessage('settingsStoreMessage', 'Dados da pizzaria salvos.', 'success');
        } catch (error) {
            setMessage('settingsStoreMessage', error.message || 'Não foi possível salvar.', 'error');
        } finally {
            button.disabled = false;
        }
    }

    function resetMenuForm() {
        state.editingMenuItemId = null;
        state.removeMenuPhoto = false;
        $('menuItemForm')?.reset();
        if ($('menuItemPhotoPreview')) $('menuItemPhotoPreview').src = DEFAULT_MENU_IMAGE;
        if ($('menuItemActive')) $('menuItemActive').checked = true;
        if ($('menuItemSubmit')) $('menuItemSubmit').textContent = 'Adicionar ao cardápio';
        if ($('menuItemCancel')) $('menuItemCancel').style.display = 'none';
    }
    function resetExtraForm() {
        state.editingExtraId = null;
        $('extraForm')?.reset();
        if ($('extraActive')) $('extraActive').checked = true;
        if ($('extraSubmit')) $('extraSubmit').textContent = 'Adicionar adicional';
        if ($('extraCancel')) $('extraCancel').style.display = 'none';
    }

    function renderMenuAdmin() {
        var list = $('storeMenuList');
        if (!list) return;
        if (!state.storefront) {
            list.innerHTML = '<div class="clients-empty">Crie sua pizzaria para montar o cardápio.</div>';
            return;
        }
        if (!state.menuItems.length) {
            list.innerHTML = '<div class="clients-empty">Nenhum item no cardápio ainda.</div>';
            return;
        }
        list.innerHTML = state.menuItems.map(function (item) {
            return '<div class="client-row store-admin-row">' +
                '<img class="menu-list-thumb" src="' + escapeHtml(item.image_url || defaultMenuImage(item.name)) + '" alt="Foto de ' + escapeHtml(item.name) + '">' +
                '<div class="client-info">' +
                    '<div class="client-name">' + escapeHtml(item.name) +
                    (item.active ? '' : ' <span class="waiting-badge">Pausado</span>') + '</div>' +
                    '<div class="client-phone">' + escapeHtml(item.category) + ' • Grande ' + money(item.base_price) + '</div>' +
                    (item.description ? '<div class="client-address">' + escapeHtml(item.description) + '</div>' : '') +
                '</div>' +
                '<div class="client-actions">' +
                    '<button type="button" class="clients-btn clients-btn-small" data-edit-menu="' + item.id + '">Editar</button>' +
                    '<button type="button" class="clients-btn clients-btn-small clients-btn-danger" data-delete-menu="' + item.id + '">Excluir</button>' +
                '</div></div>';
        }).join('');
        list.querySelectorAll('[data-edit-menu]').forEach(function (button) {
            button.addEventListener('click', function () { editMenuItem(button.dataset.editMenu); });
        });
        list.querySelectorAll('[data-delete-menu]').forEach(function (button) {
            button.addEventListener('click', function () { deleteMenuItem(button.dataset.deleteMenu); });
        });
    }

    function renderExtrasAdmin() {
        var list = $('storeExtrasList');
        if (!list) return;
        if (!state.storefront) {
            list.innerHTML = '<div class="clients-empty">Crie sua pizzaria para cadastrar adicionais.</div>';
            return;
        }
        if (!state.extras.length) {
            list.innerHTML = '<div class="clients-empty">Nenhum adicional cadastrado.</div>';
            return;
        }
        list.innerHTML = state.extras.map(function (extra) {
            return '<div class="client-row store-admin-row">' +
                '<div class="client-info"><div class="client-name">' + escapeHtml(extra.name) +
                (extra.active ? '' : ' <span class="waiting-badge">Pausado</span>') + '</div>' +
                '<div class="client-phone">' + money(extra.price) + '</div></div>' +
                '<div class="client-actions">' +
                    '<button type="button" class="clients-btn clients-btn-small" data-edit-extra="' + extra.id + '">Editar</button>' +
                    '<button type="button" class="clients-btn clients-btn-small clients-btn-danger" data-delete-extra="' + extra.id + '">Excluir</button>' +
                '</div></div>';
        }).join('');
        list.querySelectorAll('[data-edit-extra]').forEach(function (button) {
            button.addEventListener('click', function () { editExtra(button.dataset.editExtra); });
        });
        list.querySelectorAll('[data-delete-extra]').forEach(function (button) {
            button.addEventListener('click', function () { deleteExtra(button.dataset.deleteExtra); });
        });
    }

    function editMenuItem(id) {
        var item = state.menuItems.find(function (entry) { return entry.id === id; });
        if (!item) return;
        state.editingMenuItemId = id;
        $('menuItemName').value = item.name || '';
        $('menuItemDescription').value = item.description || '';
        $('menuItemCategory').value = item.category || 'salgada';
        $('menuItemPrice').value = Number(item.base_price || 0).toFixed(2);
        state.removeMenuPhoto = false;
        if ($('menuItemPhoto')) $('menuItemPhoto').value = '';
        if ($('menuItemPhotoPreview')) $('menuItemPhotoPreview').src = item.image_url || defaultMenuImage(item.name);
        $('menuItemActive').checked = !!item.active;
        $('menuItemSubmit').textContent = 'Salvar item';
        $('menuItemCancel').style.display = 'inline-flex';
        $('menuItemName').focus();
    }
    function editExtra(id) {
        var extra = state.extras.find(function (entry) { return entry.id === id; });
        if (!extra) return;
        state.editingExtraId = id;
        $('extraName').value = extra.name || '';
        $('extraPrice').value = Number(extra.price || 0).toFixed(2);
        $('extraActive').checked = !!extra.active;
        $('extraSubmit').textContent = 'Salvar adicional';
        $('extraCancel').style.display = 'inline-flex';
        $('extraName').focus();
    }

    async function saveMenuItem(event) {
        event.preventDefault();
        if (!state.storefront) return openOnboarding();
        var existing = state.editingMenuItemId
            ? state.menuItems.find(function (i) { return i.id === state.editingMenuItemId; })
            : null;
        var name = $('menuItemName').value.trim();
        var payload = {
            owner_id: state.user.id,
            storefront_id: state.storefront.id,
            name: name,
            description: $('menuItemDescription').value.trim(),
            category: $('menuItemCategory').value,
            base_price: Number($('menuItemPrice').value || 0),
            emoji: existing?.emoji || '🍕',
            image_url: existing?.image_url || defaultMenuImage(name),
            image_path: existing?.image_path || null,
            active: $('menuItemActive').checked,
            sort_order: existing?.sort_order || (state.menuItems.length + 1) * 10
        };
        if (!payload.name || !(payload.base_price >= 0)) {
            return setMessage('storeMenuMessage', 'Informe nome e preço do item.', 'error');
        }
        var file = $('menuItemPhoto')?.files?.[0] || null;
        if (file) {
            var validation = validateImageFile(file);
            if (validation) return setMessage('storeMenuMessage', validation, 'error');
        }
        var button = $('menuItemSubmit');
        button.disabled = true;
        try {
            var query = state.editingMenuItemId
                ? supabaseClient.from('storefront_menu_items').update(payload).eq('id', state.editingMenuItemId).select('*').single()
                : supabaseClient.from('storefront_menu_items').insert(payload).select('*').single();
            var result = await query;
            if (result.error) throw result.error;
            var item = result.data;
            if (file) {
                var uploaded = await uploadStoreImage(file, 'menu/' + item.id);
                var imageResult = await supabaseClient
                    .from('storefront_menu_items')
                    .update({ image_url: uploaded.url, image_path: uploaded.path })
                    .eq('id', item.id);
                if (imageResult.error) {
                    await removeStoredImage(uploaded.path);
                    throw imageResult.error;
                }
                if (existing?.image_path && existing.image_path !== uploaded.path) {
                    await removeStoredImage(existing.image_path);
                }
            } else if (state.removeMenuPhoto && existing?.image_path) {
                var resetResult = await supabaseClient
                    .from('storefront_menu_items')
                    .update({ image_url: defaultMenuImage(name), image_path: null })
                    .eq('id', item.id);
                if (resetResult.error) throw resetResult.error;
                await removeStoredImage(existing.image_path);
            }
            resetMenuForm();
            await loadMenu();
            setMessage('storeMenuMessage', 'Cardápio atualizado. A foto já aparece na loja.', 'success');
        } catch (error) {
            setMessage('storeMenuMessage', error.message || 'Não foi possível salvar o item.', 'error');
        } finally {
            button.disabled = false;
        }
    }

    async function saveExtra(event) {
        event.preventDefault();
        if (!state.storefront) return openOnboarding();
        var payload = {
            owner_id: state.user.id,
            storefront_id: state.storefront.id,
            name: $('extraName').value.trim(),
            price: Number($('extraPrice').value || 0),
            active: $('extraActive').checked,
            sort_order: state.editingExtraId
                ? (state.extras.find(function (i) { return i.id === state.editingExtraId; })?.sort_order || 0)
                : (state.extras.length + 1) * 10
        };
        if (!payload.name || !(payload.price >= 0)) {
            return setMessage('storeMenuMessage', 'Informe nome e preço do adicional.', 'error');
        }
        var query = state.editingExtraId
            ? supabaseClient.from('storefront_extras').update(payload).eq('id', state.editingExtraId)
            : supabaseClient.from('storefront_extras').insert(payload);
        var result = await query;
        if (result.error) return setMessage('storeMenuMessage', result.error.message, 'error');
        resetExtraForm();
        await loadMenu();
        setMessage('storeMenuMessage', 'Adicionais atualizados.', 'success');
    }

    async function deleteMenuItem(id) {
        if (!confirm('Excluir este item do cardápio público?')) return;
        var item = state.menuItems.find(function (entry) { return entry.id === id; });
        var result = await supabaseClient.from('storefront_menu_items').delete().eq('id', id);
        if (!result.error && item?.image_path) await removeStoredImage(item.image_path);
        if (result.error) return setMessage('storeMenuMessage', result.error.message, 'error');
        if (state.editingMenuItemId === id) resetMenuForm();
        await loadMenu();
    }
    async function deleteExtra(id) {
        if (!confirm('Excluir este adicional do cardápio público?')) return;
        var result = await supabaseClient.from('storefront_extras').delete().eq('id', id);
        if (result.error) return setMessage('storeMenuMessage', result.error.message, 'error');
        if (state.editingExtraId === id) resetExtraForm();
        await loadMenu();
    }


    async function listOwnStorageFiles(prefix) {
        var files = [];
        async function walk(path) {
            var offset = 0;
            while (true) {
                var result = await supabaseClient.storage.from(IMAGE_BUCKET).list(path, {
                    limit: 100,
                    offset: offset,
                    sortBy: { column: 'name', order: 'asc' }
                });
                if (result.error) throw result.error;
                var entries = result.data || [];
                for (var i = 0; i < entries.length; i += 1) {
                    var entry = entries[i];
                    var childPath = path + '/' + entry.name;
                    if (entry.id) {
                        files.push(childPath);
                    } else {
                        await walk(childPath);
                    }
                }
                if (entries.length < 100) break;
                offset += entries.length;
            }
        }
        await walk(prefix);
        return files;
    }

    async function deleteOwnStorageFiles(userId) {
        var files = await listOwnStorageFiles(userId);
        for (var i = 0; i < files.length; i += 100) {
            var batch = files.slice(i, i + 100);
            var result = await supabaseClient.storage.from(IMAGE_BUCKET).remove(batch);
            if (result.error) throw result.error;
        }
        var remaining = await listOwnStorageFiles(userId);
        if (remaining.length) {
            throw new Error('Não consegui remover todas as imagens. A conta não foi excluída.');
        }
        return files.length;
    }

    function clearLocalAccountData() {
        [window.localStorage, window.sessionStorage].forEach(function (storage) {
            if (!storage) return;
            var keys = [];
            for (var i = 0; i < storage.length; i += 1) keys.push(storage.key(i));
            keys.forEach(function (key) {
                if (key && (key.startsWith('pizzacore.') || key.startsWith('pizzacore-') ||
                    key.startsWith('sb-') || key.includes('auth-token'))) {
                    storage.removeItem(key);
                }
            });
        });
    }

    function updateDeleteAccountButton() {
        var button = $('deleteAccountButton');
        if (!button) return;
        button.disabled = !($('deleteAccountPassword')?.value) ||
            $('deleteAccountConfirmation')?.value.trim() !== 'EXCLUIR';
    }

    async function deleteMyAccount(event) {
        event.preventDefault();
        var button = $('deleteAccountButton');
        var password = $('deleteAccountPassword')?.value || '';
        var confirmation = $('deleteAccountConfirmation')?.value.trim() || '';
        if (!password || confirmation !== 'EXCLUIR') {
            return setMessage('deleteAccountMessage', 'Confirme sua senha e digite EXCLUIR.', 'error');
        }

        var storeLabel = state.storefront
            ? ' A pizzaria "' + state.storefront.name + '" (' + state.storefront.slug + ') também será apagada.'
            : '';
        if (!confirm('Excluir sua conta definitivamente?' + storeLabel + ' Esta ação não pode ser desfeita.')) {
            return;
        }

        button.disabled = true;
        button.textContent = 'Excluindo conta…';
        try {
            var auth = await supabaseClient.auth.getUser();
            var user = auth && auth.data ? auth.data.user : null;
            if (!user || !user.email) throw new Error('Sessão inválida. Entre novamente.');

            setMessage('deleteAccountMessage', 'Confirmando sua senha…', 'info');
            var reauth = await supabaseClient.auth.signInWithPassword({
                email: user.email,
                password: password
            });
            if (reauth.error) throw new Error('Senha incorreta. A conta não foi excluída.');
            user = reauth.data.user || user;
            state.user = user;

            setMessage('deleteAccountMessage', 'Removendo suas imagens personalizadas…', 'info');
            await deleteOwnStorageFiles(user.id);

            setMessage('deleteAccountMessage', 'Excluindo conta e dados da pizzaria…', 'info');
            var result = await supabaseClient.rpc('delete_my_account', {
                p_confirmation: 'EXCLUIR'
            });
            if (result.error) {
                // Se a rede falhar depois de o servidor concluir, confirma se
                // a sessão ainda corresponde a uma conta existente.
                var check = await supabaseClient.auth.getUser();
                if (!check.error && check.data && check.data.user) throw result.error;
            }

            if ($('deleteAccountPassword')) $('deleteAccountPassword').value = '';
            if ($('deleteAccountConfirmation')) $('deleteAccountConfirmation').value = '';
            try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (_) {}
            clearLocalAccountData();
            window.location.replace('login.html?conta-excluida=1');
        } catch (error) {
            setMessage(
                'deleteAccountMessage',
                error.message || 'Não foi possível excluir a conta.',
                'error'
            );
            button.textContent = 'Excluir minha conta definitivamente';
            updateDeleteAccountButton();
        }
    }

    function bindStoreForms() {
        ['onboarding', 'settings'].forEach(function (prefix) {
            var nameInput = $(prefix + 'StoreName');
            var slugInput = $(prefix + 'StoreSlug');
            if (nameInput && slugInput) {
                nameInput.addEventListener('input', function () {
                    if (prefix === 'onboarding' && !state.slugTouched) {
                        slugInput.value = slugify(nameInput.value);
                        checkSlug(prefix);
                    }
                });
                slugInput.addEventListener('input', function () {
                    if (prefix === 'onboarding') state.slugTouched = true;
                    checkSlug(prefix);
                });
            }
        });
        $('storeOnboardingForm')?.addEventListener('submit', createStore);
        $('settingsStoreForm')?.addEventListener('submit', updateStore);
        $('skipStoreOnboarding')?.addEventListener('click', function () {
            sessionStorage.setItem('pizzacore.storeOnboardingSkipped', '1');
            closeOnboarding();
        });
        $('openStoreOnboarding')?.addEventListener('click', openOnboarding);
        $('copyStoreLink')?.addEventListener('click', async function () {
            var input = $('storePublicLink');
            try {
                await navigator.clipboard.writeText(input.value);
                setMessage('settingsStoreMessage', 'Link copiado.', 'success');
            } catch (_) {
                input.select();
                document.execCommand('copy');
                setMessage('settingsStoreMessage', 'Link copiado.', 'success');
            }
        });
        $('saveStoreAvatar')?.addEventListener('click', saveStoreAvatar);
        $('removeStoreAvatar')?.addEventListener('click', removeStoreAvatar);
        $('storeAvatarFile')?.addEventListener('change', function (event) {
            var file = event.target.files?.[0];
            if (file && $('storeAvatarPreview')) {
                $('storeAvatarPreview').innerHTML = '<img src="' + URL.createObjectURL(file) + '" alt="Prévia da foto da pizzaria">';
            }
        });
        $('menuItemPhoto')?.addEventListener('change', function (event) {
            var file = event.target.files?.[0];
            state.removeMenuPhoto = false;
            if (file && $('menuItemPhotoPreview')) $('menuItemPhotoPreview').src = URL.createObjectURL(file);
        });
        $('removeMenuItemPhoto')?.addEventListener('click', function () {
            state.removeMenuPhoto = true;
            if ($('menuItemPhoto')) $('menuItemPhoto').value = '';
            if ($('menuItemPhotoPreview')) {
                $('menuItemPhotoPreview').src = defaultMenuImage($('menuItemName')?.value || '');
            }
        });
        $('deleteAccountForm')?.addEventListener('submit', deleteMyAccount);
        $('deleteAccountPassword')?.addEventListener('input', updateDeleteAccountButton);
        $('deleteAccountConfirmation')?.addEventListener('input', updateDeleteAccountButton);
        updateDeleteAccountButton();
        $('menuItemForm')?.addEventListener('submit', saveMenuItem);
        $('extraForm')?.addEventListener('submit', saveExtra);
        $('menuItemCancel')?.addEventListener('click', resetMenuForm);
        $('extraCancel')?.addEventListener('click', resetExtraForm);
    }

    window.initStoreAdmin = async function () {
        bindStoreForms();
        resetMenuForm();
        renderStoreIdentity();
        try {
            await loadMyStorefront({ showOnboarding: true });
        } catch (error) {
            console.warn('[PizzaCore Loja]', error && error.message ? error.message : error);
            setMessage('settingsStoreMessage', 'Não foi possível carregar sua pizzaria agora.', 'error');
        }
    };
    window.refreshStoreAdmin = function () {
        return loadMyStorefront({ showOnboarding: false }).catch(function (error) {
            console.warn('[PizzaCore Loja]', error && error.message ? error.message : error);
        });
    };
    window.openStoreOnboarding = openOnboarding;
})();
