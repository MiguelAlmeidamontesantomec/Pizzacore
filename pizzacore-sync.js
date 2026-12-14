/* --- SINCRONIZAÇÃO PIZZACORE <-> SUPABASE (pizzacore-sync.js) ---
 *
 * O dashboard continua usando o localStorage como cache de trabalho
 * (mesmas chaves e formatos de sempre). Esta camada, carregada depois
 * de supabase-client.js e antes de receita.js/dashboard:
 *
 *  1. Intercepta gravações nas chaves de negócio e agenda (debounce)
 *     o envio para o Supabase.
 *  2. Na abertura, depois da autenticação, busca os dados do usuário:
 *     - coleção com dados remotos  -> popula o localStorage (payload
 *       guarda o objeto local completo, round-trip fiel) e re-renderiza;
 *     - coleção remota vazia com dados locais -> primeira migração
 *       (envia o local para o Supabase).
 *  3. Gravações locais viram insert/update por (owner_id, external_id),
 *     preenchendo as colunas normalizadas e o payload. Exclusões locais
 *     apagam as linhas remotas correspondentes, mas só depois que a
 *     carga inicial terminou (nunca apaga no escuro).
 *  4. recipe_ingredients e order_items são reconstruídos de forma
 *     normalizada a partir dos payloads quando os vínculos resolvem.
 *  5. Pedidos e clientes criados fora do dashboard (ex.: página pública
 *     de pedidos) são mesclados de volta via Realtime + polling, sem
 *     reload e sem serem apagados por uma sincronização local.
 *  6. Falha de rede/Supabase não quebra o dashboard: o localStorage
 *     continua funcionando como cache/offline e o erro vai ao console.
 */

(function () {
    'use strict';

    if (typeof supabaseClient === 'undefined') {
        console.warn('[PizzaCore Sync] supabaseClient não encontrado; sincronização desligada.');
        return;
    }

    var DEBOUNCE_MS = 800;

    // Coleções: chave do localStorage -> tabela e regras de mapeamento.
    var COLLECTIONS = {
        clients: {
            storageKey: 'pizzacore.clients.v1',
            table: 'clients',
            externalId: function (item) {
                return String(item.phoneId || item.id || digitsOnly(item.phone) || '');
            },
            naturalKey: function (row) { return row.phone || ''; },
            localNaturalKey: function (item) {
                return String(item.phoneId || digitsOnly(item.phone) || '');
            },
            toRow: function (item) {
                return {
                    name: String(item.name || 'Sem nome'),
                    phone: String(item.phoneId || digitsOnly(item.phone) || ''),
                    address: item.address || null
                };
            },
            fromRow: function (row) {
                return {
                    phoneId: row.phone || row.external_id || '',
                    name: row.name || '',
                    phone: row.phone || '',
                    address: row.address || '',
                    source: (row.payload && row.payload.source) || 'dashboard',
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                };
            }
        },
        stockProducts: {
            storageKey: 'pizzacore.stock.products.v1',
            table: 'stock_products',
            externalId: function (item) { return String(item.id || item.name || ''); },
            naturalKey: function (row) { return String(row.name || '').toLowerCase(); },
            localNaturalKey: function (item) { return String(item.name || '').toLowerCase(); },
            toRow: function (item, ctx) {
                var level = ctx.stockLevelByName[item.name] || 0;
                return {
                    name: String(item.name || 'Sem nome'),
                    unit: String(item.unit || 'un'),
                    // A coluna tem check >= 0; o saldo real (mesmo negativo)
                    // continua derivável do histórico/payload.
                    quantity: Math.max(0, round3(level)),
                    unit_cost: ctx.unitCostByName[item.name] || 0,
                    expires_at: ctx.expiryByName[item.name] || null
                };
            },
            fromRow: function (row) {
                return {
                    id: row.external_id || row.id,
                    name: row.name || '',
                    type: 'alimento',
                    unit: row.unit || 'un',
                    ean: '',
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                };
            }
        },
        recipes: {
            storageKey: 'pizzacore.recipes.v1',
            table: 'recipes',
            externalId: function (item) { return String(item.id || item.name || ''); },
            naturalKey: function (row) { return String(row.name || '').toLowerCase(); },
            localNaturalKey: function (item) { return String(item.name || '').toLowerCase(); },
            toRow: function (item) {
                return {
                    name: String(item.name || 'Sem nome'),
                    sale_price: Math.max(0, toNumber(item.price)),
                    active: true
                };
            },
            fromRow: function (row) {
                return {
                    id: row.external_id || row.id,
                    name: row.name || '',
                    price: toNumber(row.sale_price),
                    ingredients: []
                };
            }
        },
        employees: {
            storageKey: 'pizzacore.employees.v1',
            table: 'employees',
            externalId: function (item) { return String(item.id || item.name || ''); },
            toRow: function (item) {
                var salary = toNumberOrNull(item.salary);
                return {
                    name: String(item.name || 'Sem nome'),
                    role: item.role || null,
                    salary: salary !== null && salary >= 0 ? salary : null,
                    phone: item.phone || null,
                    active: true
                };
            },
            fromRow: function (row) {
                return {
                    id: row.external_id || row.id,
                    name: row.name || '',
                    role: row.role || '',
                    salary: row.salary != null ? String(row.salary) : '',
                    phone: row.phone || '',
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                };
            }
        },
        orders: {
            storageKey: 'pizzacore.orders.v1',
            table: 'orders',
            externalId: function (item) { return String(item.id || ''); },
            toRow: function (item, ctx) {
                var status = ['atendimento', 'preparo', 'entregue', 'cancelado'].indexOf(item.status) >= 0
                    ? item.status : 'atendimento';
                var source = item.source === 'site' ? 'site' : 'dashboard';
                var confirmationStatus = item.confirmationStatus === 'awaiting_whatsapp'
                    ? 'awaiting_whatsapp' : 'confirmed';
                return {
                    client_id: ctx.clientUuidByExternalId[String(item.clientPhoneId || '')] || null,
                    status: status,
                    total: Math.max(0, toNumber(item.orderValue)),
                    payment: item.paymentMethod || null,
                    notes: item.notes || null,
                    stock_applied: typeof item.stockApplied === 'boolean'
                        ? item.stockApplied
                        : (source === 'dashboard' && status !== 'cancelado'),
                    source: source,
                    public_code: item.code || null,
                    customer_name: item.customerName || null,
                    customer_phone: item.customerPhone || item.clientPhoneId || null,
                    customer_address: item.customerAddress || null,
                    payment_method: item.paymentMethod || null,
                    confirmation_status: confirmationStatus,
                    items: Array.isArray(item.items) ? item.items : [],
                    subtotal: item.subtotal == null ? null : Math.max(0, toNumber(item.subtotal)),
                    delivery_fee: item.deliveryFee == null ? null : Math.max(0, toNumber(item.deliveryFee)),
                    fulfillment_type: item.fulfillmentType === 'pickup' ? 'pickup' : 'delivery',
                    estimated_time: item.estimatedTime || null
                };
            },
            fromRow: function (row) {
                var items = Array.isArray(row.items) ? row.items : [];
                var quantity = items.reduce(function (sum, item) {
                    return sum + Math.max(0, Math.round(toNumber(item && item.quantity)));
                }, 0);
                var title = items.length ? items.map(function (item) {
                    return Math.max(1, Math.round(toNumber(item.quantity) || 1)) + 'x ' +
                        String(item.name || 'Item') +
                        (item.size ? ' (' + item.size + ')' : '');
                }).join(', ') : (row.notes || 'Pedido');
                return {
                    id: row.external_id || row.id,
                    code: row.public_code || '',
                    clientPhoneId: row.customer_phone || '',
                    title: title,
                    recipeId: null,
                    quantity: quantity || 1,
                    orderValue: toNumber(row.total),
                    subtotal: row.subtotal == null ? null : toNumber(row.subtotal),
                    deliveryFee: row.delivery_fee == null ? null : toNumber(row.delivery_fee),
                    status: row.status || 'atendimento',
                    source: row.source || 'dashboard',
                    confirmationStatus: row.confirmation_status || 'confirmed',
                    customerName: row.customer_name || '',
                    customerPhone: row.customer_phone || '',
                    customerAddress: row.customer_address || '',
                    customerAddressDetails: row.payload && row.payload.customerAddressDetails || null,
                    fulfillmentType: row.fulfillment_type || (row.payload && row.payload.fulfillmentType) || 'delivery',
                    estimatedTime: row.estimated_time || (row.payload && row.payload.estimatedTime) || '',
                    paymentMethod: row.payment_method || row.payment || '',
                    notes: row.notes || '',
                    items: items,
                    stockApplied: !!row.stock_applied,
                    createdAt: row.created_at,
                    updatedAt: row.updated_at
                };
            }
        },
        stockHistory: {
            storageKey: 'pizzacore.stock.history.v1',
            table: 'stock_movements',
            externalId: function (item) { return String(item.id || ''); },
            // product_id é NOT NULL: movimentação de produto excluído não
            // tem como ser gravada normalizada e é pulada (com aviso).
            skipIfUnresolved: true,
            toRow: function (item, ctx) {
                var productUuid = ctx.productUuidByName[item.productName] || null;
                if (!productUuid) return null;
                var qty = toNumber(item.quantity);
                var invoice = String(item.invoice || '');
                var kind = 'ajuste';
                if (invoice === 'VENDA AUTOMÁTICA') kind = 'baixa_pedido';
                else if (invoice.indexOf('ESTORNO') === 0) kind = 'estorno';
                else if (qty > 0) kind = 'entrada';
                var cost = toNumber(item.cost);
                var row = {
                    product_id: productUuid,
                    kind: kind,
                    quantity: round3(qty),
                    unit_cost: cost > 0 && qty !== 0 ? round2(cost / Math.abs(qty)) : null,
                    note: invoice || null
                };
                if (isValidIsoDate(item.date)) row.created_at = item.date;
                return row;
            },
            fromRow: function (row, ctx) {
                return {
                    id: row.external_id || row.id,
                    productName: ctx.productNameByUuid[row.product_id] || '',
                    unit: 'un',
                    quantity: toNumber(row.quantity),
                    cost: row.unit_cost != null
                        ? round2(toNumber(row.unit_cost) * Math.abs(toNumber(row.quantity))) : 0,
                    invoice: row.note || '',
                    expiry: 'N/A',
                    date: row.created_at
                };
            }
        }
    };

    // Ordem importa: pedidos dependem de clientes; movimentações, de produtos.
    var COLLECTION_ORDER = ['clients', 'stockProducts', 'recipes', 'employees', 'orders', 'stockHistory'];

    var state = {
        user: null,
        initialized: false,
        initializing: null,
        suppress: false,          // true ao gravar o local a partir do remoto
        dirtyBeforeInit: {},      // coleções editadas antes da carga inicial
        allowDeletes: {},         // exclusões remotas liberadas por coleção
        timers: {},
        realtimeChannel: null,
        pollTimer: null,
        queue: Promise.resolve()  // serializa as sincronizações
    };

    /* ---------------- utilidades ---------------- */

    function digitsOnly(value) {
        return String(value || '').replace(/\D/g, '');
    }

    function toNumber(value) {
        var n = Number(value);
        return isFinite(n) ? n : 0;
    }

    function toNumberOrNull(value) {
        if (value === null || value === undefined || value === '') return null;
        var n = Number(value);
        return isFinite(n) ? n : null;
    }

    function round2(n) { return Math.round(n * 100) / 100; }
    function round3(n) { return Math.round(n * 1000) / 1000; }

    function isValidIsoDate(value) {
        return typeof value === 'string' && !isNaN(Date.parse(value));
    }

    function readLocal(collectionName) {
        try {
            var raw = localStorage.getItem(COLLECTIONS[collectionName].storageKey);
            var parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function writeLocal(collectionName, items) {
        state.suppress = true;
        try {
            localStorage.setItem(
                COLLECTIONS[collectionName].storageKey,
                JSON.stringify(items)
            );
        } finally {
            state.suppress = false;
        }
    }

    var TOMBSTONE_KEY = 'pizzacore.sync.tombstones.v1';
    var MERGED_COLLECTIONS = ['clients', 'orders'];

    function readTombstones() {
        try {
            var parsed = JSON.parse(localStorage.getItem(TOMBSTONE_KEY) || '{}');
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function rememberTombstones(collectionName, externalIds) {
        if (!externalIds.length) return;
        var all = readTombstones();
        var now = Date.now();
        all[collectionName] = all[collectionName] || {};
        externalIds.forEach(function (id) { all[collectionName][String(id)] = now; });
        Object.keys(all).forEach(function (collection) {
            Object.keys(all[collection] || {}).forEach(function (id) {
                if (now - Number(all[collection][id] || 0) > 10 * 60 * 1000) {
                    delete all[collection][id];
                }
            });
        });
        try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(all)); } catch (e) {}
    }

    function isTombstoned(collectionName, externalId) {
        var all = readTombstones();
        var at = all[collectionName] && all[collectionName][String(externalId)];
        return !!at && Date.now() - Number(at) <= 10 * 60 * 1000;
    }

    function itemTimestamp(item) {
        var value = item && (item.updatedAt || item.createdAt);
        var time = value ? Date.parse(value) : NaN;
        return isNaN(time) ? 0 : time;
    }

    function mergeRemoteItems(collectionName, remoteRows, ctx) {
        var config = COLLECTIONS[collectionName];
        var localItems = readLocal(collectionName);
        var byExternalId = {};
        var changed = false;

        localItems.forEach(function (item) {
            if (!item || typeof item !== 'object') return;
            var externalId = config.externalId(item);
            if (externalId) byExternalId[String(externalId)] = item;
        });

        remoteRows.forEach(function (row) {
            var externalId = row.external_id ? String(row.external_id) : '';
            if (!externalId || isTombstoned(collectionName, externalId)) return;
            var remoteItem = rowToLocalItem(collectionName, row, ctx);
            var localItem = byExternalId[externalId];
            if (!localItem) {
                localItems.push(remoteItem);
                byExternalId[externalId] = remoteItem;
                changed = true;
                return;
            }
            var remoteTime = Date.parse(row.updated_at || '') || itemTimestamp(remoteItem);
            if (remoteTime > itemTimestamp(localItem)) {
                var index = localItems.indexOf(localItem);
                if (index >= 0) localItems[index] = remoteItem;
                byExternalId[externalId] = remoteItem;
                changed = true;
            }
        });

        if (changed) writeLocal(collectionName, localItems);
        return changed;
    }

    function ensureLocalIds(collectionName, items) {
        // Objetos sem id ganham um id estável, persistido no local,
        // para o external_id não mudar a cada sincronização.
        var changed = false;
        items.forEach(function (item) {
            if (!item || typeof item !== 'object') return;
            if (!COLLECTIONS[collectionName].externalId(item)) {
                item.id = 'sync-' + Date.now().toString(36) + '-' +
                    Math.random().toString(16).slice(2, 10);
                changed = true;
            }
        });
        if (changed) writeLocal(collectionName, items);
        return items;
    }

    function logError(context, error) {
        console.warn('[PizzaCore Sync] ' + context + ':', error && error.message ? error.message : error);
    }

    /* ---------------- contexto de vínculos ---------------- */

    function buildContext() {
        var history = readLocal('stockHistory');
        var ctx = {
            stockLevelByName: {},
            unitCostByName: {},
            expiryByName: {},
            clientUuidByExternalId: {},
            productUuidByName: {},
            productNameByUuid: {},
            recipeUuidByExternalId: {},
            orderUuidByExternalId: {}
        };
        history.forEach(function (entry) {
            if (!entry || !entry.productName) return;
            var qty = toNumber(entry.quantity);
            ctx.stockLevelByName[entry.productName] =
                (ctx.stockLevelByName[entry.productName] || 0) + qty;
            var cost = toNumber(entry.cost);
            if (qty > 0 && cost > 0) {
                ctx.unitCostByName[entry.productName] = round2(cost / qty);
            }
            if (typeof entry.expiry === 'string' &&
                /^\d{4}-\d{2}-\d{2}$/.test(entry.expiry)) {
                ctx.expiryByName[entry.productName] = entry.expiry;
            }
        });
        return ctx;
    }

    function rememberRemoteIds(collectionName, rows, ctx) {
        rows.forEach(function (row) {
            if (!row || !row.id) return;
            if (collectionName === 'clients' && row.external_id) {
                ctx.clientUuidByExternalId[String(row.external_id)] = row.id;
            }
            if (collectionName === 'stockProducts') {
                if (row.name) ctx.productUuidByName[row.name] = row.id;
                ctx.productNameByUuid[row.id] = row.name || '';
            }
            if (collectionName === 'recipes' && row.external_id) {
                ctx.recipeUuidByExternalId[String(row.external_id)] = row.id;
            }
            if (collectionName === 'orders' && row.external_id) {
                ctx.orderUuidByExternalId[String(row.external_id)] = row.id;
            }
        });
    }

    async function fetchRemoteRows(table) {
        var result = await supabaseClient
            .from(table)
            .select('*')
            .eq('owner_id', state.user.id);
        if (result.error) throw result.error;
        return result.data || [];
    }

    async function refreshLinkMaps(ctx) {
        // Mapas de vínculos a partir do estado remoto atual.
        var jobs = [
            ['clients', 'clients'],
            ['stockProducts', 'stock_products'],
            ['recipes', 'recipes'],
            ['orders', 'orders']
        ];
        for (var i = 0; i < jobs.length; i++) {
            var rows = await fetchRemoteRows(jobs[i][1]);
            rememberRemoteIds(jobs[i][0], rows, ctx);
        }
    }

    /* ---------------- sincronização de uma coleção ---------------- */

    async function syncCollection(collectionName, ctx, options) {
        options = options || {};
        var config = COLLECTIONS[collectionName];
        var remoteRows = await fetchRemoteRows(config.table);
        if (MERGED_COLLECTIONS.indexOf(collectionName) >= 0) {
            // Pedido/cliente criado fora deste navegador entra no cache
            // antes de qualquer exclusão ser calculada.
            mergeRemoteItems(collectionName, remoteRows, ctx);
        }
        var items = ensureLocalIds(collectionName, readLocal(collectionName));

        var remoteByExternalId = {};
        var remoteByNaturalKey = {};
        remoteRows.forEach(function (row) {
            if (row.external_id) remoteByExternalId[String(row.external_id)] = row;
            if (config.naturalKey) {
                var key = config.naturalKey(row);
                if (key) remoteByNaturalKey[key] = row;
            }
        });

        var seenRemoteIds = {};
        var toInsert = [];
        var toUpdate = [];
        var skipped = 0;
        var seenExternalIds = {};

        items.forEach(function (item) {
            if (!item || typeof item !== 'object') return;
            var externalId = config.externalId(item);
            if (!externalId) { skipped++; return; }
            // Ids locais repetidos (ex.: Date.now() no mesmo ms) não podem
            // derrubar o lote inteiro: vale a primeira ocorrência.
            if (seenExternalIds[externalId]) { skipped++; return; }
            seenExternalIds[externalId] = true;

            var fields = config.toRow(item, ctx);
            if (!fields) { skipped++; return; } // vínculo não resolvido

            var row = Object.assign({}, fields, {
                owner_id: state.user.id,
                external_id: externalId,
                payload: item
            });

            var existing = remoteByExternalId[externalId] || null;
            if (!existing && config.naturalKey && config.localNaturalKey) {
                existing = remoteByNaturalKey[config.localNaturalKey(item)] || null;
            }

            if (existing) {
                seenRemoteIds[existing.id] = true;
                toUpdate.push({ id: existing.id, row: row });
            } else {
                toInsert.push(row);
            }
        });

        if (skipped > 0) {
            console.warn('[PizzaCore Sync] ' + collectionName + ': ' + skipped +
                ' item(ns) sem vínculo/id foram pulados nesta sincronização.');
        }

        var finalRows = remoteRows.slice();

        if (toInsert.length > 0) {
            var inserted = await supabaseClient
                .from(config.table)
                .insert(toInsert)
                .select('*');
            if (inserted.error) throw inserted.error;
            finalRows = finalRows.concat(inserted.data || []);
        }

        for (var i = 0; i < toUpdate.length; i++) {
            var updated = await supabaseClient
                .from(config.table)
                .update(toUpdate[i].row)
                .eq('id', toUpdate[i].id)
                .eq('owner_id', state.user.id)
                .select('*');
            if (updated.error) throw updated.error;
            var updatedRow = (updated.data || [])[0];
            if (updatedRow) {
                finalRows = finalRows.map(function (r) {
                    return r.id === updatedRow.id ? updatedRow : r;
                });
            }
        }

        // Exclusões: linhas remotas do dono que sumiram do local.
        // Só depois da carga inicial e nunca na primeira migração de
        // uma coleção editada antes dela terminar.
        if (options.allowDeletes && state.allowDeletes[collectionName]) {
            var localExternalIds = {};
            items.forEach(function (item) {
                if (item && typeof item === 'object') {
                    var ext = config.externalId(item);
                    if (ext) localExternalIds[ext] = true;
                }
            });
            var toDeleteIds = remoteRows
                .filter(function (row) {
                    return row.external_id &&
                        !localExternalIds[String(row.external_id)] &&
                        !seenRemoteIds[row.id];
                })
                .map(function (row) { return row.id; });

            if (toDeleteIds.length > 0) {
                var deleted = await supabaseClient
                    .from(config.table)
                    .delete()
                    .eq('owner_id', state.user.id)
                    .in('id', toDeleteIds);
                if (deleted.error) throw deleted.error;
                finalRows = finalRows.filter(function (r) {
                    return toDeleteIds.indexOf(r.id) < 0;
                });
            }
        }

        rememberRemoteIds(collectionName, finalRows, ctx);
        return finalRows;
    }

    /* ---------------- tabelas filhas normalizadas ---------------- */

    async function rebuildRecipeIngredients(ctx) {
        var recipes = readLocal('recipes');
        var rows = [];
        var unresolved = 0;

        recipes.forEach(function (recipe) {
            var recipeUuid = ctx.recipeUuidByExternalId[String(recipe.id || '')];
            if (!recipeUuid || !Array.isArray(recipe.ingredients)) return;
            var seenProducts = {};
            recipe.ingredients.forEach(function (ingredient) {
                var productUuid = ctx.productUuidByName[ingredient.name];
                var qty = toNumber(ingredient.qty);
                if (!productUuid || qty <= 0 || seenProducts[productUuid]) {
                    unresolved++;
                    return;
                }
                seenProducts[productUuid] = true;
                rows.push({
                    recipe_id: recipeUuid,
                    product_id: productUuid,
                    owner_id: state.user.id,
                    quantity: round3(qty)
                });
            });
        });

        var cleared = await supabaseClient
            .from('recipe_ingredients')
            .delete()
            .eq('owner_id', state.user.id);
        if (cleared.error) throw cleared.error;

        if (rows.length > 0) {
            var inserted = await supabaseClient.from('recipe_ingredients').insert(rows);
            if (inserted.error) throw inserted.error;
        }
        if (unresolved > 0) {
            console.warn('[PizzaCore Sync] recipe_ingredients: ' + unresolved +
                ' ingrediente(s) sem produto correspondente no estoque foram pulados.');
        }
    }

    async function rebuildOrderItems(ctx) {
        var orders = readLocal('orders');
        var rows = [];

        orders.forEach(function (order) {
            var orderUuid = ctx.orderUuidByExternalId[String(order.id || '')];
            if (!orderUuid) return;
            if (Array.isArray(order.items) && order.items.length) {
                order.items.forEach(function (item) {
                    var itemQty = Math.max(1, Math.round(toNumber(item.quantity) || 1));
                    rows.push({
                        order_id: orderUuid,
                        recipe_id: null,
                        owner_id: state.user.id,
                        title: String(item.name || 'Item') +
                            (item.size ? ' (' + item.size + ')' : ''),
                        quantity: itemQty,
                        unit_price: Math.max(0, round2(toNumber(item.unit_price)))
                    });
                });
                return;
            }
            var qty = Math.max(1, Math.round(toNumber(order.quantity) || 1));
            rows.push({
                order_id: orderUuid,
                recipe_id: ctx.recipeUuidByExternalId[String(order.recipeId || '')] || null,
                owner_id: state.user.id,
                title: String(order.title || 'Pedido'),
                quantity: qty,
                unit_price: Math.max(0, round2(toNumber(order.orderValue) / qty))
            });
        });

        var cleared = await supabaseClient
            .from('order_items')
            .delete()
            .eq('owner_id', state.user.id);
        if (cleared.error) throw cleared.error;

        if (rows.length > 0) {
            var inserted = await supabaseClient.from('order_items').insert(rows);
            if (inserted.error) throw inserted.error;
        }
    }

    async function rebuildChildren(ctx) {
        // Filhas são derivadas dos payloads: falha aqui não desfaz a
        // sincronização principal, só fica registrada no console.
        try { await rebuildRecipeIngredients(ctx); }
        catch (e) { logError('recipe_ingredients', e); }
        try { await rebuildOrderItems(ctx); }
        catch (e) { logError('order_items', e); }
    }

    /* ---------------- carga inicial / primeira migração ---------------- */

    function rowToLocalItem(collectionName, row, ctx) {
        var config = COLLECTIONS[collectionName];
        if (row.payload && typeof row.payload === 'object' &&
            !Array.isArray(row.payload)) {
            return row.payload;
        }
        return config.fromRow(row, ctx);
    }

    function rerenderAll() {
        // Funções existentes do dashboard/receita.js (globais). Cada uma
        // é chamada com proteção para uma falha não travar as demais.
        var calls = [
            'renderClients',
            'populateOrderClientsSelect',
            'populateOrderRecipeSelect',
            'renderOrders',
            'updateOrdersPieChart',
            'updateFinancialReport',
            'renderSavedRecipes',
            'populateIngredientSelect',
            'renderRegisteredProducts',
            'renderStockLevels',
            'renderStockHistory',
            'populateStockSelect',
            'renderEmployees'
        ];
        calls.forEach(function (name) {
            try {
                if (typeof window[name] === 'function') window[name]();
            } catch (e) {
                logError('re-render ' + name, e);
            }
        });
    }

    async function initialize() {
        if (state.initialized) return true;
        if (state.initializing) return state.initializing;

        state.initializing = (async function () {
            var auth = await supabaseClient.auth.getUser();
            var user = auth && auth.data ? auth.data.user : null;
            if (!user) return false; // checkSession() cuida do redirect
            state.user = user;

            // O cache local é por navegador, não por conta: se outra conta
            // logar aqui, os dados locais da conta anterior não podem ser
            // enviados para ela. Sem marcador (primeiro uso), o local é
            // tratado como sendo do usuário atual (primeira migração).
            var ownerMarker = null;
            try { ownerMarker = localStorage.getItem('pizzacore.sync.owner.v1'); } catch (e) {}
            if (ownerMarker && ownerMarker !== user.id) {
                COLLECTION_ORDER.forEach(function (name) { writeLocal(name, []); });
                state.dirtyBeforeInit = {};
            }

            var ctx = buildContext();
            var remoteByCollection = {};
            for (var i = 0; i < COLLECTION_ORDER.length; i++) {
                var name = COLLECTION_ORDER[i];
                remoteByCollection[name] =
                    await fetchRemoteRows(COLLECTIONS[name].table);
                rememberRemoteIds(name, remoteByCollection[name], ctx);
            }

            var pulledAny = false;
            var pushedAny = false;

            for (var j = 0; j < COLLECTION_ORDER.length; j++) {
                var collectionName = COLLECTION_ORDER[j];
                var remoteRows = remoteByCollection[collectionName];
                var localItems = readLocal(collectionName);
                var editedBeforeInit = !!state.dirtyBeforeInit[collectionName];

                if (MERGED_COLLECTIONS.indexOf(collectionName) >= 0) {
                    var mergedChanged = mergeRemoteItems(collectionName, remoteRows, ctx);
                    if (mergedChanged) pulledAny = true;
                    var mergedItems = readLocal(collectionName);
                    var remoteIds = {};
                    remoteRows.forEach(function (row) {
                        if (row.external_id) remoteIds[String(row.external_id)] = true;
                    });
                    var hasLocalOnly = mergedItems.some(function (item) {
                        var externalId = COLLECTIONS[collectionName].externalId(item);
                        return externalId && !remoteIds[String(externalId)];
                    });
                    var hasTombstone = remoteRows.some(function (row) {
                        return row.external_id && isTombstoned(collectionName, row.external_id);
                    });
                    if (hasLocalOnly || hasTombstone || editedBeforeInit) {
                        state.allowDeletes[collectionName] = true;
                        await syncCollection(collectionName, ctx, { allowDeletes: true });
                        pushedAny = true;
                    }
                } else if (remoteRows.length > 0 && !editedBeforeInit) {
                    // Remoto manda: popula o cache local.
                    var items = remoteRows.map(function (row) {
                        return rowToLocalItem(collectionName, row, ctx);
                    });
                    writeLocal(collectionName, items);
                    pulledAny = true;
                } else if (localItems.length > 0 || editedBeforeInit) {
                    // Remoto vazio (primeira migração) ou edição feita
                    // durante a carga: envia o local, sem apagar nada.
                    await syncCollection(collectionName, ctx, { allowDeletes: false });
                    pushedAny = true;
                }
                state.allowDeletes[collectionName] = true;
            }

            if (pushedAny) await rebuildChildren(ctx);
            try {
                localStorage.setItem('pizzacore.sync.owner.v1', user.id);
            } catch (e) {}
            state.initialized = true;
            startRemoteWatch();
            if (pulledAny) rerenderAll();
            return true;
        })();

        try {
            return await state.initializing;
        } catch (e) {
            logError('carga inicial (seguindo com o cache local)', e);
            return false;
        } finally {
            state.initializing = null;
        }
    }

    /* ---------------- agendamento a partir das gravações locais ---------------- */

    function enqueue(task) {
        state.queue = state.queue.then(task, task);
        return state.queue;
    }

    async function refreshRemoteCollections() {
        if (!state.initialized || !state.user) return false;
        var ctx = buildContext();
        var changed = false;
        for (var i = 0; i < MERGED_COLLECTIONS.length; i++) {
            var collectionName = MERGED_COLLECTIONS[i];
            var rows = await fetchRemoteRows(COLLECTIONS[collectionName].table);
            rememberRemoteIds(collectionName, rows, ctx);
            if (mergeRemoteItems(collectionName, rows, ctx)) changed = true;
        }
        if (changed) rerenderAll();
        return changed;
    }

    function queueRemoteRefresh() {
        enqueue(async function () {
            try { await refreshRemoteCollections(); }
            catch (e) { logError('atualizar pedidos/clientes remotos', e); }
        });
    }

    function startRemoteWatch() {
        if (!state.user) return;
        if (!state.pollTimer) {
            state.pollTimer = setInterval(function () {
                if (document.visibilityState === 'visible') queueRemoteRefresh();
            }, 15000);
        }
        if (state.realtimeChannel || typeof supabaseClient.channel !== 'function') return;
        try {
            state.realtimeChannel = supabaseClient
                .channel('pizzacore-dashboard-' + state.user.id)
                .on('postgres_changes', {
                    event: '*', schema: 'public', table: 'orders',
                    filter: 'owner_id=eq.' + state.user.id
                }, queueRemoteRefresh)
                .on('postgres_changes', {
                    event: '*', schema: 'public', table: 'clients',
                    filter: 'owner_id=eq.' + state.user.id
                }, queueRemoteRefresh)
                .subscribe();
        } catch (e) {
            logError('assinar atualizações em tempo real', e);
        }
    }

    function scheduleSync(collectionName) {
        if (!state.initialized) state.dirtyBeforeInit[collectionName] = true;
        clearTimeout(state.timers[collectionName]);
        state.timers[collectionName] = setTimeout(function () {
            enqueue(async function () {
                try {
                    var ready = await initialize();
                    if (!ready) return; // offline/sem sessão: tenta na próxima gravação
                    if (MERGED_COLLECTIONS.indexOf(collectionName) >= 0) {
                        await refreshRemoteCollections();
                    }
                    var ctx = buildContext();
                    await refreshLinkMaps(ctx);
                    await syncCollection(collectionName, ctx, { allowDeletes: true });
                    if (collectionName === 'clients') {
                        await syncCollection('orders', ctx, { allowDeletes: true });
                    }
                    if (collectionName === 'stockProducts') {
                        // Renomear/excluir produto afeta os vínculos do
                        // histórico: re-sincroniza as movimentações em seguida.
                        await syncCollection('stockHistory', ctx, { allowDeletes: true });
                    }
                    if (['clients', 'stockProducts', 'recipes', 'orders'].indexOf(collectionName) >= 0) {
                        await rebuildChildren(ctx);
                    }
                } catch (e) {
                    logError('sincronizar ' + collectionName, e);
                }
            });
        }, DEBOUNCE_MS);
    }

    var keyToCollection = {};
    COLLECTION_ORDER.forEach(function (name) {
        keyToCollection[COLLECTIONS[name].storageKey] = name;
    });

    var originalGetItem = Storage.prototype.getItem;
    var originalSetItem = Storage.prototype.setItem;
    var originalRemoveItem = Storage.prototype.removeItem;

    function captureRemovedItems(collectionName, oldRaw, newRaw) {
        if (MERGED_COLLECTIONS.indexOf(collectionName) < 0) return;
        try {
            var oldItems = oldRaw ? JSON.parse(oldRaw) : [];
            var newItems = newRaw ? JSON.parse(newRaw) : [];
            if (!Array.isArray(oldItems) || !Array.isArray(newItems)) return;
            var config = COLLECTIONS[collectionName];
            var newIds = {};
            newItems.forEach(function (item) {
                var externalId = item && config.externalId(item);
                if (externalId) newIds[String(externalId)] = true;
            });
            var removed = [];
            oldItems.forEach(function (item) {
                var externalId = item && config.externalId(item);
                if (externalId && !newIds[String(externalId)]) removed.push(String(externalId));
            });
            rememberTombstones(collectionName, removed);
        } catch (e) {}
    }

    Storage.prototype.setItem = function (key, value) {
        var collectionName = keyToCollection[key];
        var oldRaw = this === window.localStorage && !state.suppress && collectionName
            ? originalGetItem.call(this, key) : null;
        originalSetItem.call(this, key, value);
        if (this === window.localStorage && !state.suppress && collectionName) {
            captureRemovedItems(collectionName, oldRaw, value);
            scheduleSync(collectionName);
        }
    };

    Storage.prototype.removeItem = function (key) {
        var collectionName = keyToCollection[key];
        var oldRaw = this === window.localStorage && !state.suppress && collectionName
            ? originalGetItem.call(this, key) : null;
        originalRemoveItem.call(this, key);
        if (this === window.localStorage && !state.suppress && collectionName) {
            captureRemovedItems(collectionName, oldRaw, null);
            scheduleSync(collectionName);
        }
    };

    /* ---------------- partida ---------------- */

    function start() {
        enqueue(function () { return initialize(); });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    // Se a sessão só aparecer depois (ex.: retorno do login), tenta de novo.
    if (supabaseClient.auth && typeof supabaseClient.auth.onAuthStateChange === 'function') {
        supabaseClient.auth.onAuthStateChange(function (event, session) {
            if (event === 'SIGNED_IN' && session && !state.initialized) start();
        });
    }

    // Acesso manual para depuração no console, sem uso pelo dashboard.
    window.PizzaCoreSync = {
        initialize: initialize,
        syncNow: function () {
            COLLECTION_ORDER.forEach(scheduleSync);
        },
        refreshRemote: queueRemoteRefresh
    };
})();
