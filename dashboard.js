        const STORAGE_KEYS = {
            timeZone: 'pizzacore.timeZone',
            theme: 'pizzacore.theme'
        };

        function getSelectedTimeZone() {
            return localStorage.getItem(STORAGE_KEYS.timeZone) || 'America/Sao_Paulo';
        }

        function applyTimeZone(timeZone) {
            localStorage.setItem(STORAGE_KEYS.timeZone, timeZone);
            updateClock();
        }

        function getSelectedTheme() {
            return localStorage.getItem(STORAGE_KEYS.theme) || 'black';
        }

        function applyTheme(theme) {
            document.documentElement.dataset.theme = theme;
            localStorage.setItem(STORAGE_KEYS.theme, theme);
        }

        function isMobileLayout() {
            return window.matchMedia('(max-width: 768px)').matches;
        }

        function openSidebar() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebar-overlay');
            if (!sidebar || !overlay) return;

            sidebar.classList.add('is-open');
            overlay.classList.add('is-visible');
            document.body.classList.add('sidebar-open');
        }

        function closeSidebar() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebar-overlay');
            if (!sidebar || !overlay) return;

            sidebar.classList.remove('is-open');
            overlay.classList.remove('is-visible');
            document.body.classList.remove('sidebar-open');
        }

        function toggleSidebar() {
            const sidebar = document.getElementById('sidebar');
            if (!sidebar) return;

            if (sidebar.classList.contains('is-open')) closeSidebar();
            else openSidebar();
        }

        function syncSidebarForViewport() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebar-overlay');
            if (!sidebar || !overlay) return;

            if (isMobileLayout()) {
                sidebar.classList.add('is-mobile');
                closeSidebar();
            } else {
                sidebar.classList.remove('is-mobile');
                sidebar.classList.remove('is-open');
                overlay.classList.remove('is-visible');
            }
        }

        function updateClock() {
            const now = new Date();
            const timeZone = getSelectedTimeZone();

            const timeOptions = {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false,
                timeZone
            };

            const dateOptions = {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone
            };

            try {
                document.getElementById('current-time').innerText = now.toLocaleTimeString('pt-BR', timeOptions);
                document.getElementById('current-date').innerText = now.toLocaleDateString('pt-BR', dateOptions);
            } catch {
                // Fallback raro (caso o navegador não suporte timeZone)
                const fallbackTimeOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false };
                document.getElementById('current-time').innerText = now.toLocaleTimeString('pt-BR', fallbackTimeOptions);
                document.getElementById('current-date').innerText = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
            }
        }

        const CLIENTS_STORAGE_KEY = 'pizzacore.clients.v1';
        // Telefone (somente dígitos) vira o ID único do cliente
        let editingClientId = null; // phoneId

        function normalizePhoneId(phone) {
            // ID: somente dígitos, limitado a 11 (DDD + 9 dígitos)
            const digits = String(phone || '').replace(/\D/g, '').slice(0, 11);
            return digits;
        }

        function formatPhone(phoneId) {
            const digits = normalizePhoneId(phoneId);
            if (digits.length < 10) return digits;
            const ddd = digits.slice(0, 2);
            const rest = digits.slice(2);
            if (rest.length === 9) {
                return `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`;
            }
            if (rest.length === 8) {
                return `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
            }
            return `(${ddd}) ${rest}`;
        }

        function loadClients() {
            // Migra dados antigos (id aleatório) para phoneId como chave
            try {
                const raw = localStorage.getItem(CLIENTS_STORAGE_KEY);
                const parsed = raw ? JSON.parse(raw) : [];
                const list = Array.isArray(parsed) ? parsed : [];

                const byPhoneId = new Map();
                for (const item of list) {
                    const phoneId = normalizePhoneId(item?.phoneId || item?.phone || '');
                    const name = String(item?.name || '').trim();
                    if (!phoneId || !name) continue;

                    const createdAt = item?.createdAt || new Date().toISOString();
                    const updatedAt = item?.updatedAt || createdAt;
                    byPhoneId.set(phoneId, {
                        phoneId,
                        name,
                        phone: formatPhone(phoneId),
                        address: String(item?.address || ''),
                        source: item?.source === 'site' ? 'site' : 'dashboard',
                        createdAt,
                        updatedAt
                    });
                }

                return Array.from(byPhoneId.values());
            } catch {
                return [];
            }
        }

        function saveClients(clients) {
            localStorage.setItem(CLIENTS_STORAGE_KEY, JSON.stringify(clients));
        }

        function isValidPhoneId(phoneId) {
            // Aceita 10 ou 11 dígitos (DDD + 8/9)
            return phoneId.length === 10 || phoneId.length === 11;
        }

        function setClientFormMode(mode) {
            const title = document.getElementById('clientFormTitle');
            const saveBtn = document.getElementById('clientSaveBtn');
            const cancelBtn = document.getElementById('clientCancelBtn');

            if (mode === 'edit') {
                if (title) title.innerText = 'Editar cliente';
                if (saveBtn) saveBtn.innerText = 'Atualizar';
                if (cancelBtn) cancelBtn.style.display = 'inline-flex';
            } else {
                if (title) title.innerText = 'Novo cliente';
                if (saveBtn) saveBtn.innerText = 'Salvar';
                if (cancelBtn) cancelBtn.style.display = 'none';
            }
        }

        function resetClientForm() {
            const nameInput = document.getElementById('clientName');
            const phoneInput = document.getElementById('clientPhone');
            if (nameInput) nameInput.value = '';
            if (phoneInput) phoneInput.value = '';
        }

        function cancelClientEdit() {
            editingClientId = null;
            setClientFormMode('create');
            resetClientForm();
        }

        function startClientEdit(clientId) {
            const clients = loadClients();
            const client = clients.find((c) => c.phoneId === clientId);
            if (!client) return;

            editingClientId = clientId;
            setClientFormMode('edit');

            const nameInput = document.getElementById('clientName');
            const phoneInput = document.getElementById('clientPhone');
            if (nameInput) nameInput.value = client.name || '';
            if (phoneInput) phoneInput.value = client.phone || '';

            if (nameInput) nameInput.focus();
        }

        function deleteClient(clientId) {
            const ok = confirm('Excluir este cliente?');
            if (!ok) return;

            const clients = loadClients().filter((c) => c.phoneId !== clientId);
            saveClients(clients);
            if (editingClientId === clientId) cancelClientEdit();
            renderClients();
        }

        function renderClients() {
            const listEl = document.getElementById('clientList');
            const emptyEl = document.getElementById('clientEmpty');
            const countEl = document.getElementById('clientCount');
            if (!listEl) return;

            const clients = loadClients().slice().sort((a, b) => {
                const an = String(a.name || '').toLowerCase();
                const bn = String(b.name || '').toLowerCase();
                return an.localeCompare(bn);
            });

            listEl.innerHTML = '';
            if (countEl) countEl.innerText = String(clients.length);

            if (clients.length === 0) {
                if (emptyEl) emptyEl.style.display = 'block';
                return;
            }

            if (emptyEl) emptyEl.style.display = 'none';

            for (const client of clients) {
                const row = document.createElement('div');
                row.className = 'client-row';

                const info = document.createElement('div');
                info.className = 'client-info';

                const name = document.createElement('div');
                name.className = 'client-name';
                name.innerText = client.name || '';

                const phone = document.createElement('div');
                phone.className = 'client-phone';
                phone.innerText = client.phone || formatPhone(client.phoneId);

                info.appendChild(name);
                info.appendChild(phone);
                if (client.address) {
                    const address = document.createElement('div');
                    address.className = 'client-address';
                    address.innerText = client.address;
                    info.appendChild(address);
                }
                if (client.source === 'site') {
                    const source = document.createElement('span');
                    source.className = 'source-badge';
                    source.innerText = 'Veio do site';
                    info.appendChild(source);
                }

                const actions = document.createElement('div');
                actions.className = 'client-actions';

                const editBtn = document.createElement('button');
                editBtn.type = 'button';
                editBtn.className = 'clients-btn clients-btn-small';
                editBtn.innerHTML = '<i class="fa-solid fa-pen"></i> Editar';
                editBtn.addEventListener('click', () => startClientEdit(client.phoneId));

                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'clients-btn clients-btn-small clients-btn-danger';
                delBtn.innerHTML = '<i class="fa-solid fa-trash"></i> Excluir';
                delBtn.addEventListener('click', () => deleteClient(client.phoneId));

                actions.appendChild(editBtn);
                actions.appendChild(delBtn);

                row.appendChild(info);
                row.appendChild(actions);
                listEl.appendChild(row);
            }
        }

        function initClients() {
            const form = document.getElementById('clientForm');
            if (!form) return;

            const phoneInput = document.getElementById('clientPhone');
            if (phoneInput) {
                phoneInput.addEventListener('input', (e) => {
                    const el = e.target;
                    const phoneId = normalizePhoneId(el.value);
                    el.value = formatPhone(phoneId);
                });
            }

            form.addEventListener('submit', (e) => {
                e.preventDefault();

                const nameInput = document.getElementById('clientName');
                const phoneInput = document.getElementById('clientPhone');

                const name = String(nameInput?.value || '').trim();
                const phoneId = normalizePhoneId(phoneInput?.value || '');

                if (!name) return alert('Informe o nome do cliente.');
                if (!phoneId) return alert('Informe o telefone do cliente.');
                if (!isValidPhoneId(phoneId)) return alert('Telefone inválido. Use DDD + número (10 ou 11 dígitos).');

                const clients = loadClients();
                const nowIso = new Date().toISOString();

                if (editingClientId) {
                    const idx = clients.findIndex((c) => c.phoneId === editingClientId);
                    if (idx >= 0) {
                        const isChangingPhone = phoneId !== editingClientId;
                        if (isChangingPhone && clients.some((c) => c.phoneId === phoneId)) {
                            return alert('Este telefone já está cadastrado.');
                        }

                        // Se mudar o telefone (ID), remove o registro antigo e cria/atualiza com novo phoneId
                        if (isChangingPhone) {
                            clients.splice(idx, 1);
                            clients.push({
                                ...clients[idx],
                                phoneId,
                                name,
                                phone: formatPhone(phoneId),
                                updatedAt: nowIso
                            });
                        } else {
                            clients[idx] = { ...clients[idx], name, phoneId, phone: formatPhone(phoneId), updatedAt: nowIso };
                        }

                        saveClients(clients);
                        cancelClientEdit();
                        renderClients();
                        return;
                    }
                }

                if (clients.some((c) => c.phoneId === phoneId)) {
                    return alert('Este telefone já está cadastrado.');
                }

                clients.push({
                    phoneId,
                    name,
                    phone: formatPhone(phoneId),
                    address: '',
                    source: 'dashboard',
                    createdAt: nowIso,
                    updatedAt: nowIso
                });

                saveClients(clients);
                resetClientForm();
                renderClients();
            });

            renderClients();
        }

        const ORDERS_STORAGE_KEY = 'pizzacore.orders.v1';
        const ORDER_STATUSES = ['atendimento', 'preparo', 'entregue', 'cancelado'];

        let ordersPieChart = null;

        function getOrderCounts() {
            const orders = loadOrders();
            const counts = {
                atendimento: 0,
                preparo: 0,
                entregue: 0,
                cancelado: 0
            };
            for (const o of orders) {
                const status = ORDER_STATUSES.includes(o.status) ? o.status : 'atendimento';
                counts[status] += 1;
            }
            return counts;
        }

        function initOrdersPieChart() {
            const canvas = document.getElementById('ordersPieChart');
            if (!canvas) return;
            if (typeof Chart === 'undefined') return;

            const counts = getOrderCounts();
            const total = counts.atendimento + counts.preparo + counts.entregue + counts.cancelado;
            const emptyEl = document.getElementById('reportEmpty');

            if (emptyEl) emptyEl.style.display = total === 0 ? 'block' : 'none';

            const ctx = canvas.getContext('2d');
            ordersPieChart = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Atendimento', 'Preparo', 'Entregue', 'Cancelado'],
                    datasets: [
                        {
                            data: [counts.atendimento, counts.preparo, counts.entregue, counts.cancelado],
                            backgroundColor: ['#FB4B02', '#0B5ED7', '#0A7D2C', '#D32F2F'],
                            borderColor: '#ffffff',
                            borderWidth: 2,
                            hoverOffset: 6
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '62%',
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: (ctx) => {
                                    const value = Number(ctx.raw || 0);
                                    const data = Array.isArray(ctx?.dataset?.data) ? ctx.dataset.data : [];
                                    const t = data.reduce((sum, n) => sum + Number(n || 0), 0) || 1;
                                    const pct = Math.round((value / t) * 100);
                                    return ` ${ctx.label}: ${value} (${pct}%)`;
                                }
                            }
                        }
                    }
                }
            });

            updateOrdersPieChart();
        }

        function updateOrdersPieChart() {
            const totalEl = document.getElementById('report-total');
            const emptyEl = document.getElementById('reportEmpty');
            const canvas = document.getElementById('ordersPieChart');
            const legendA = document.getElementById('legend-line-atendimento');
            const legendP = document.getElementById('legend-line-preparo');
            const legendE = document.getElementById('legend-line-entregue');
            const legendC = document.getElementById('legend-line-cancelado');
            const counts = getOrderCounts();
            const total = counts.atendimento + counts.preparo + counts.entregue + counts.cancelado;

            if (totalEl) totalEl.innerText = `Total: ${total}`;
            if (emptyEl) emptyEl.style.display = total === 0 ? 'block' : 'none';
            if (canvas) canvas.style.visibility = total === 0 ? 'hidden' : 'visible';

            const labelPt = (n) => (n === 1 ? 'pedido' : 'pedidos');
            if (legendA) legendA.innerHTML = `<span class="dot dot-atendimento"></span> Atendimento: ${counts.atendimento} ${labelPt(counts.atendimento)}`;
            if (legendP) legendP.innerHTML = `<span class="dot dot-preparo"></span> Preparo: ${counts.preparo} ${labelPt(counts.preparo)}`;
            if (legendE) legendE.innerHTML = `<span class="dot dot-entregue"></span> Entregue: ${counts.entregue} ${labelPt(counts.entregue)}`;
            if (legendC) legendC.innerHTML = `<span class="dot dot-cancelado"></span> Cancelado: ${counts.cancelado} ${labelPt(counts.cancelado)}`;

            if (!ordersPieChart) return;
            ordersPieChart.data.datasets[0].data = [counts.atendimento, counts.preparo, counts.entregue, counts.cancelado];
            ordersPieChart.update('none');
        }

        /* --- MÓDULO FINANCEIRO --- */
        function updateFinancialReport() {
            // 1. Calcular Vendas (Entradas): pedidos cancelados e pedidos
            // do site ainda aguardando confirmação no WhatsApp não entram.
            const orders = loadOrders();
            let totalIncome = 0;
            orders.forEach(order => {
                if (order.status !== 'cancelado' && order.confirmationStatus !== 'awaiting_whatsapp') {
                    totalIncome += Number(order.orderValue) || 0;
                }
            });

            // 2. Calcular Gastos (Saídas de Estoque)
            // Lê o histórico de estoque
            const history = JSON.parse(localStorage.getItem('pizzacore.stock.history.v1')) || [];
            let totalExpenses = 0;
            history.forEach(entry => {
                // Soma apenas o campo 'cost' (Custo).
                // Nota: As baixas automáticas de receita têm cost: 0, então não afetam o gasto, o que está correto.
                // O gasto real acontece na COMPRA (Entrada de Nota).
                totalExpenses += Number(entry.cost) || 0;
            });

            // 3. Calcular Saldo
            const netBalance = totalIncome - totalExpenses;

            // 4. Atualizar na Tela
            const elIncome = document.getElementById('fin-total-income');
            const elExpenses = document.getElementById('fin-total-expenses');
            const elBalance = document.getElementById('fin-net-balance');

            if (elIncome) elIncome.innerText = `R$ ${totalIncome.toFixed(2)}`;
            if (elExpenses) elExpenses.innerText = `R$ ${totalExpenses.toFixed(2)}`;

            if (elBalance) {
                elBalance.innerText = `R$ ${netBalance.toFixed(2)}`;
                // Muda a cor do saldo: Verde se positivo, Vermelho se negativo
                if (netBalance >= 0) elBalance.style.color = '#0A7D2C';
                else elBalance.style.color = '#D32F2F';
            }
        }

        function loadOrders() {
            try {
                const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
                const parsed = raw ? JSON.parse(raw) : [];
                const list = Array.isArray(parsed) ? parsed : [];
                // Migração: status antigo "pagamento" vira "entregue"
                return list.map((o) => {
                    const nextStatus = o?.status === 'pagamento' ? 'entregue' : o?.status;
                    return { ...o, status: nextStatus };
                });
            } catch {
                return [];
            }
        }

        function saveOrders(orders) {
            localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
        }

        function generateOrderId() {
            if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
            return String(Date.now()) + '-' + Math.random().toString(16).slice(2);
        }

        function getClientDisplayByPhoneId(phoneId) {
            const clients = loadClients();
            const c = clients.find((x) => x.phoneId === phoneId);
            if (!c) return { name: 'Cliente não encontrado', phone: formatPhone(phoneId) };
            return { name: c.name || 'Sem nome', phone: c.phone || formatPhone(c.phoneId) };
        }

        function populateOrderClientsSelect() {
            const select = document.getElementById('orderClient');
            if (!select) return;

            const clients = loadClients().slice().sort((a, b) => {
                const an = String(a.name || '').toLowerCase();
                const bn = String(b.name || '').toLowerCase();
                return an.localeCompare(bn);
            });

            const current = select.value;
            select.innerHTML = '<option value="">Selecione um cliente...</option>';

            for (const c of clients) {
                const opt = document.createElement('option');
                opt.value = c.phoneId;
                opt.textContent = `${c.name} • ${c.phone || formatPhone(c.phoneId)}`;
                select.appendChild(opt);
            }

            // mantém seleção se ainda existir
            if (current && clients.some((c) => c.phoneId === current)) select.value = current;
        }

        function setDropzoneHandlers() {
            document.querySelectorAll('.kanban-dropzone').forEach((zone) => {
                zone.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    zone.classList.add('is-dragover');
                });
                zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
                zone.addEventListener('drop', (e) => {
                    e.preventDefault();
                    zone.classList.remove('is-dragover');
                    const orderId = e.dataTransfer?.getData('text/plain');
                    const status = zone.id.replace('col-', '');
                    if (!orderId) return;
                    moveOrder(orderId, status);
                });
            });
        }

        function moveOrder(orderId, newStatus) {
            if (!ORDER_STATUSES.includes(newStatus)) return;
            
            const orders = loadOrders();
            const idx = orders.findIndex((o) => o.id === orderId);
            if (idx < 0) return;

            const order = orders[idx];
            const oldStatus = order.status;

            // Se nada mudou, sai
            if (oldStatus === newStatus) return;

            const isSiteOrder = order.source === 'site';
            const hasAppliedStock = order.stockApplied !== false && !!order.recipeId;

            // LÓGICA DE ESTOQUE
            // 1. Se está CANCELANDO (e não estava cancelado antes) -> Devolve estoque
            // Pedido do site ainda não baixa estoque nesta versão simples.
            if (newStatus === 'cancelado' && oldStatus !== 'cancelado') {
                if (hasAppliedStock && order.quantity) {
                    const devolvido = returnOrderStock(order.recipeId, order.quantity);
                    if (devolvido) alert('Pedido cancelado. Itens devolvidos ao estoque.');
                } else if (!isSiteOrder) {
                    alert('Aviso: Pedido antigo sem dados de receita. Estoque não alterado.');
                }
            }
            
            // 2. Se está DESCANCELANDO (tirando de cancelado para outro) -> Baixa estoque de novo
            if (oldStatus === 'cancelado' && newStatus !== 'cancelado') {
                if (!isSiteOrder && order.recipeId && order.quantity) {
                    let result = processOrderStockDeduction(order.recipeId, order.quantity);
                    if (result && result.error === 'insufficient_stock') {
                        const proceed = confirm(
                            'Estoque insuficiente para reativar este pedido:\n' +
                            formatStockShortages(result.shortages) +
                            '\n\nReativar mesmo assim, deixando o estoque negativo?'
                        );
                        if (!proceed) return;
                        result = processOrderStockDeduction(order.recipeId, order.quantity, { allowInsufficient: true });
                    }
                    if (result && !result.error) alert('Pedido reativado. Estoque baixado novamente.');
                }
            }

            // Atualiza status. Ao sair de Atendimento, um pedido do site
            // deixa de aguardar confirmação: o dono já viu o WhatsApp.
            const nowIso = new Date().toISOString();
            orders[idx] = {
                ...order,
                status: newStatus,
                confirmationStatus: isSiteOrder && newStatus !== 'atendimento'
                    ? 'confirmed'
                    : (order.confirmationStatus || 'confirmed'),
                confirmedAt: isSiteOrder && newStatus !== 'atendimento'
                    ? (order.confirmedAt || nowIso)
                    : order.confirmedAt,
                stockApplied: isSiteOrder ? false : order.stockApplied,
                updatedAt: nowIso
            };
            saveOrders(orders);
            renderOrders();
            
            // Atualiza financeiro se a view estiver ativa
            if (typeof updateFinancialReport === 'function') updateFinancialReport();
        }

        function deleteOrder(orderId) {
            const ok = confirm('Excluir este pedido? Se ele não estiver cancelado, os itens voltam ao estoque.');
            if (!ok) return;
            const order = loadOrders().find((o) => o.id === orderId);
            // Pedido cancelado já devolveu o estoque ao ser cancelado; os demais devolvem agora.
            // Pedido do site não baixou estoque nesta versão.
            if (order && order.status !== 'cancelado' && order.source !== 'site' && order.stockApplied !== false && order.recipeId && order.quantity) {
                returnOrderStock(order.recipeId, order.quantity);
            }
            const orders = loadOrders().filter((o) => o.id !== orderId);
            saveOrders(orders);
            renderOrders();
            if (typeof updateFinancialReport === 'function') updateFinancialReport();
        }

        function clearOrders() {
            const ok = confirm('Tem certeza que deseja apagar TODOS os pedidos? Os itens dos pedidos não cancelados voltam ao estoque.');
            if (!ok) return;
            loadOrders()
                .filter((o) => o.status !== 'cancelado' && o.source !== 'site' && o.stockApplied !== false && o.recipeId && o.quantity)
                .forEach((o) => returnOrderStock(o.recipeId, o.quantity));
            localStorage.removeItem(ORDERS_STORAGE_KEY);
            renderOrders();
            if (typeof updateFinancialReport === 'function') updateFinancialReport();
        }

        function renderOrders() {
            const orders = loadOrders();
            const byStatus = { atendimento: [], preparo: [], entregue: [], cancelado: [] };

            for (const o of orders) {
                const status = ORDER_STATUSES.includes(o.status) ? o.status : 'atendimento';
                byStatus[status].push(o);
            }

            // Ordenar (mais novo primeiro)
            for (const s of ORDER_STATUSES) {
                byStatus[s].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
            }

            // Atualizar contadores e limpar colunas
            ORDER_STATUSES.forEach(s => {
                const zone = document.getElementById(`col-${s}`);
                const count = document.getElementById(`count-${s}`);
                if (zone) zone.innerHTML = '';
                if (count) count.innerText = byStatus[s].length;
            });

            // Renderizar Cards
            for (const status of ORDER_STATUSES) {
                const zone = document.getElementById(`col-${status}`);
                if (!zone) continue;

                for (const o of byStatus[status]) {
                    const card = document.createElement('div');
                    card.className = 'order-card';
                    card.draggable = true;
                    // Visual para cancelado
                    if (status === 'cancelado') card.style.opacity = '0.6';

                    card.addEventListener('dragstart', (e) => {
                        e.dataTransfer?.setData('text/plain', o.id);
                    });

                    const client = getClientDisplayByPhoneId(o.clientPhoneId);

                    const top = document.createElement('div');
                    top.className = 'order-top';
                    top.innerHTML = `<div class="order-title">${escapeHtml(o.title || 'Pedido')}</div>`;
                    
                    // Botão de Excluir Definitivo
                    const delBtn = document.createElement('button');
                    delBtn.className = 'order-icon-btn';
                    delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
                    delBtn.title = 'Excluir permanentemente';
                    delBtn.onclick = () => deleteOrder(o.id);
                    top.appendChild(delBtn);

                    const meta = document.createElement('div');
                    meta.className = 'order-meta';
                    const displayName = o.customerName || client.name;
                    const displayPhone = o.customerPhone ? formatPhone(o.customerPhone) : client.phone;
                    meta.textContent = `${displayName} • ${displayPhone}`;

                    const badges = document.createElement('div');
                    badges.className = 'order-badges';
                    if (o.source === 'site') {
                        const siteBadge = document.createElement('span');
                        siteBadge.className = 'source-badge';
                        siteBadge.textContent = o.code ? `Site • ${o.code}` : 'Site';
                        badges.appendChild(siteBadge);
                        if (o.confirmationStatus === 'awaiting_whatsapp') {
                            const waitingBadge = document.createElement('span');
                            waitingBadge.className = 'waiting-badge';
                            waitingBadge.textContent = 'Aguardando WhatsApp';
                            badges.appendChild(waitingBadge);
                        }
                        const fulfillmentBadge = document.createElement('span');
                        fulfillmentBadge.className = 'source-badge';
                        fulfillmentBadge.textContent = o.fulfillmentType === 'pickup'
                            ? `Retirada • ${o.estimatedTime || '20 min'}`
                            : `Entrega • ${o.estimatedTime || '30 a 45 min'}`;
                        badges.appendChild(fulfillmentBadge);
                    }

                    const value = document.createElement('div');
                    value.className = 'order-value';
                    value.textContent = `R$ ${(Number(o.orderValue) || 0).toFixed(2).replace('.', ',')}`;

                    let details = null;
                    if (o.source === 'site') {
                        details = document.createElement('details');
                        details.className = 'order-details';
                        const summary = document.createElement('summary');
                        summary.textContent = o.fulfillmentType === 'pickup' ? 'Ver retirada e pagamento' : 'Ver entrega e pagamento';
                        details.appendChild(summary);
                        const lines = [];
                        if (Array.isArray(o.items)) {
                            o.items.forEach((item) => {
                                const extras = Array.isArray(item.extras) && item.extras.length
                                    ? ` + ${item.extras.join(', ')}` : '';
                                lines.push(`${item.quantity || 1}x ${item.name || 'Item'}${item.size ? ` (${item.size})` : ''}${extras}`);
                            });
                        }
                        lines.push(o.fulfillmentType === 'pickup' ? 'Recebimento: Retirar no balcão' : 'Recebimento: Entrega');
                        if (o.estimatedTime) lines.push(`Tempo estimado: ${o.estimatedTime}`);
                        if (o.fulfillmentType !== 'pickup' && o.customerAddress) lines.push(`Endereço: ${o.customerAddress}`);
                        if (o.paymentMethod) lines.push(`Pagamento: ${o.paymentMethod}`);
                        if (o.fulfillmentType === 'pickup') lines.push('Retirada: sem taxa');
                        else if (o.deliveryFee != null) lines.push(`Entrega: R$ ${(Number(o.deliveryFee) || 0).toFixed(2).replace('.', ',')}`);
                        if (o.notes) lines.push(`Obs.: ${o.notes}`);
                        lines.forEach((line) => {
                            const div = document.createElement('div');
                            div.textContent = line;
                            details.appendChild(div);
                        });
                    }

                    const stamp = document.createElement('div');
                    stamp.className = 'order-stamp';
                    stamp.textContent = (o.createdAt || '').slice(0, 16).replace('T', ' ');

                    const footer = document.createElement('div');
                    footer.className = 'order-footer';

                    // Botão Mover Esquerda
                    const leftBtn = document.createElement('button');
                    leftBtn.className = 'order-move-btn';
                    leftBtn.innerHTML = '<i class="fa-solid fa-arrow-left"></i>';
                    leftBtn.disabled = status === 'atendimento';
                    leftBtn.onclick = () => {
                        const idx = ORDER_STATUSES.indexOf(status);
                        if (idx > 0) moveOrder(o.id, ORDER_STATUSES[idx - 1]);
                    };

                    // Botão Mover Direita
                    const rightBtn = document.createElement('button');
                    rightBtn.className = 'order-move-btn';
                    rightBtn.innerHTML = '<i class="fa-solid fa-arrow-right"></i>';
                    rightBtn.disabled = status === 'cancelado';
                    rightBtn.onclick = () => {
                        const idx = ORDER_STATUSES.indexOf(status);
                        if (idx < ORDER_STATUSES.length - 1) moveOrder(o.id, ORDER_STATUSES[idx + 1]);
                    };
                    
                    // Botão de Cancelar Rápido (Se não estiver cancelado)
                    if (status !== 'cancelado') {
                        const cancelBtn = document.createElement('button');
                        cancelBtn.className = 'order-move-btn';
                        cancelBtn.style.color = '#D32F2F';
                        cancelBtn.style.borderColor = '#D32F2F';
                        cancelBtn.innerHTML = '<i class="fa-solid fa-ban"></i>';
                        cancelBtn.title = 'Cancelar Pedido';
                        cancelBtn.onclick = () => moveOrder(o.id, 'cancelado');
                        footer.appendChild(leftBtn);
                        footer.appendChild(cancelBtn);
                        footer.appendChild(rightBtn);
                    } else {
                        // Se já estiver cancelado, mostra apenas botões de mover
                        footer.appendChild(leftBtn);
                        footer.appendChild(rightBtn);
                    }

                    card.appendChild(top);
                    if (badges.childNodes.length) card.appendChild(badges);
                    card.appendChild(meta);
                    card.appendChild(value);
                    if (details) card.appendChild(details);
                    card.appendChild(stamp);
                    card.appendChild(footer);
                    zone.appendChild(card);
                }
            }
            
            updateOrdersPieChart();
        }

        function initOrders() {
            const form = document.getElementById('orderForm');
            if (!form) return;

            populateOrderClientsSelect();
            setDropzoneHandlers();

            form.addEventListener('submit', (e) => {
                e.preventDefault();

                const clientPhoneId = String(document.getElementById('orderClient')?.value || '').trim();
                const recipeId = document.getElementById('orderProduct')?.value;
                const qty = Number(document.getElementById('orderQty')?.value || 1);

                if (!clientPhoneId) return alert('Selecione um cliente.');
                if (!recipeId) return alert('Selecione o produto.');
                if (!Number.isFinite(qty) || qty <= 0) return alert('Informe uma quantidade válida.');

                // Baixa no estoque (Venda), avisando antes se faltar ingrediente
                let result = processOrderStockDeduction(recipeId, qty);

                if (!result) return alert('Erro: Receita não encontrada.');
                if (result.error === 'insufficient_stock') {
                    const proceed = confirm(
                        'Estoque insuficiente para este pedido:\n' +
                        formatStockShortages(result.shortages) +
                        '\n\nCriar o pedido mesmo assim, deixando o estoque negativo?'
                    );
                    if (!proceed) return;
                    result = processOrderStockDeduction(recipeId, qty, { allowInsufficient: true });
                    if (!result || result.error) return alert('Erro: Receita não encontrada.');
                }

                const title = `${qty}x ${result.name}`;
                const nowIso = new Date().toISOString();
                const orders = loadOrders();
                
                orders.push({
                    id: generateOrderId(),
                    clientPhoneId,
                    title,
                    recipeId, // salva ID da receita
                    quantity: qty, // salva quantidade
                    orderValue: result.totalValue,
                    status: 'atendimento',
                    source: 'dashboard',
                    confirmationStatus: 'confirmed',
                    stockApplied: true,
                    createdAt: nowIso,
                    updatedAt: nowIso
                });
                
                saveOrders(orders);

                document.getElementById('orderQty').value = 1;
                renderOrders();
                alert(`Pedido criado! Valor total: R$ ${result.totalValue.toFixed(2)}`);

                if (typeof updateFinancialReport === 'function') updateFinancialReport();
            });

            renderOrders();
        }

        function initSettings() {
            applyTheme(getSelectedTheme());

            const timezoneSelect = document.getElementById('timezoneSelect');
            const themeSelect = document.getElementById('themeSelect');

            if (timezoneSelect) {
                timezoneSelect.value = getSelectedTimeZone();
                timezoneSelect.addEventListener('change', (e) => {
                    applyTimeZone(e.target.value);
                });
            }

            if (themeSelect) {
                themeSelect.value = getSelectedTheme();
                themeSelect.addEventListener('change', (e) => {
                    applyTheme(e.target.value);
                });
            }
        }
        
        initSettings();
        initClients();
        initOrders();
        initOrdersPieChart();
        syncSidebarForViewport();
        window.addEventListener('resize', syncSidebarForViewport);

        // Se abrir em outra aba e mudar pedidos/clientes, reflete aqui
        window.addEventListener('storage', (e) => {
            if (e.key === ORDERS_STORAGE_KEY) {
                renderOrders();
            }
            if (e.key === CLIENTS_STORAGE_KEY) {
                populateOrderClientsSelect();
                renderClients();
            }
        });

        // No mobile, tocar em um item do menu fecha a sidebar
        document.querySelectorAll('.sidebar-nav a').forEach((a) => {
            a.addEventListener('click', () => {
                if (isMobileLayout()) closeSidebar();
            });
        });

        setInterval(updateClock, 1000);
        updateClock();

        function showView(viewId) {
            const allViews = document.querySelectorAll('.content-view');
            allViews.forEach(function(view) {
                view.style.display = 'none';
            });
            
            const targetView = document.getElementById('view-' + viewId);
            if (!targetView) {
                console.error(`View com ID 'view-${viewId}' não encontrada.`);
                return;
            }

            if (viewId === 'relatorio') {
                targetView.style.display = 'block';
                updateOrdersPieChart();
                updateFinancialReport();
            } else if (viewId === 'agenda') {
                targetView.style.display = 'flex';
                renderCalendar();
            } else if (viewId === 'clientes') {
                targetView.style.display = 'block';
                renderClients();
                populateOrderClientsSelect();
            } else if (viewId === 'receitas') {
                targetView.style.display = 'block';
                initRecipesView(); // receitas.js
            } else if (viewId === 'pedidos') {
                targetView.style.display = 'block';
                populateOrderClientsSelect();
                populateOrderRecipeSelect(); // receitas.js
                renderOrders();
            } else if (viewId === 'funcionarios') {
                targetView.style.display = 'block';
                initEmployees();
            } else if (viewId === 'configuracoes') {
                targetView.style.display = 'block';
                if (typeof refreshStoreAdmin === 'function') refreshStoreAdmin();
            } else {
                targetView.style.display = 'block';
            }
        }

        let dateFocus = new Date();

        function renderCalendar() {
            const grid = document.getElementById('calendar-days');
            const display = document.getElementById('month-year-display');
            grid.innerHTML = '';
            const currentMonthTitle = dateFocus.toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
            display.innerText = currentMonthTitle.toUpperCase();

            const firstDayIndex = new Date(dateFocus.getFullYear(), dateFocus.getMonth(), 1).getDay();
            const totalDaysInMonth = new Date(dateFocus.getFullYear(), dateFocus.getMonth() + 1, 0).getDate();

            for (let i = 0; i < firstDayIndex; i++) {
                const emptyDiv = document.createElement('div');
                emptyDiv.className = 'day empty';
                grid.appendChild(emptyDiv);
            }
            
            const today = new Date();
            for (let day = 1; day <= totalDaysInMonth; day++) {
                const dayDiv = document.createElement('div');
                dayDiv.className = 'day';
                dayDiv.innerText = day;
                
                const isToday = day === today.getDate() && 
                                dateFocus.getMonth() === today.getMonth() && 
                                dateFocus.getFullYear() === today.getFullYear();
                
                if (isToday) {
                    dayDiv.classList.add('today');
                }
                grid.appendChild(dayDiv);
            }
        }

        function changeMonth(step) {
            dateFocus.setMonth(dateFocus.getMonth() + step);
            renderCalendar();
        }

        /* --- MÓDULO DE ESTOQUE ATUALIZADO (5 ABAS + VALIDADE) --- */
    
    const STOCK_PRODUCTS_KEY = 'pizzacore.stock.products.v1';
    const STOCK_HISTORY_KEY = 'pizzacore.stock.history.v1';
    let editingProductId = null;
    let editingEntryId = null; // controle de edição de nota de entrada

    // 1. Alternar entre Abas
    window.showStockTab = function(tabName) {
        document.querySelectorAll('.stock-tab-content').forEach(el => el.classList.remove('active'));
        document.querySelectorAll('.stock-nav-btn').forEach(btn => btn.classList.remove('active'));

        const targetContent = document.getElementById('tab-' + tabName);
        if (targetContent) targetContent.classList.add('active');
        
        // Atualiza estilo dos botões
        const buttons = document.querySelectorAll('.stock-nav-btn');
        buttons.forEach(b => {
            // Lógica simples para identificar o botão correto baseado no nome da função onclick
            if(b.getAttribute('onclick').includes(tabName)) {
                b.classList.add('active');
            }
        });

        // Ações específicas ao abrir cada aba
        if (tabName === 'cadastrados') renderRegisteredProducts();
        if (tabName === 'estoque') renderStockLevels();
        if (tabName === 'entrada') populateStockSelect();
        if (tabName === 'historico') renderStockHistory();
        
        // Limpa edição se sair da aba de cadastro
        if (tabName !== 'novo') cancelEditProduct(false);
    };

    // 2. Helpers
    function getStockProducts() {
        return JSON.parse(localStorage.getItem(STOCK_PRODUCTS_KEY)) || [];
    }

    function getStockHistory() {
        return JSON.parse(localStorage.getItem(STOCK_HISTORY_KEY)) || [];
    }

    function saveStockProducts(products) {
        localStorage.setItem(STOCK_PRODUCTS_KEY, JSON.stringify(products));
    }

    function getProductStockLevel(productName) {
        const history = getStockHistory();
        // Soma as quantidades deste produto
        return history
            .filter(h => h.productName === productName)
            .reduce((sum, h) => sum + Number(h.quantity), 0);
    }

    // 3. ABA CADASTRADOS (Editar / Excluir)
    function renderRegisteredProducts() {
        const listEl = document.getElementById('registeredProductList');
        const products = getStockProducts();
        listEl.innerHTML = '';

        if (products.length === 0) {
            listEl.innerHTML = '<div class="clients-empty">Nenhum produto cadastrado.</div>';
            return;
        }

        products.sort((a, b) => a.name.localeCompare(b.name));

        products.forEach(p => {
            const row = document.createElement('div');
            row.className = 'client-row';
            
            let icon = 'box';
            if(p.type === 'alimento') icon = 'wheat-awn';
            if(p.type === 'bebida') icon = 'bottle-water';
            if(p.type === 'embalagem') icon = 'box-open';

            row.innerHTML = `
                <div class="client-info">
                    <div class="client-name">
                        <i class="fa-solid fa-${icon}" style="color: #666; margin-right:8px;"></i>
                        ${escapeHtml(p.name)}
                    </div>
                    <div class="client-phone">
                        ${escapeHtml(p.ean ? 'EAN: ' + p.ean : 'S/ Cód')} • ${escapeHtml(p.unit)} • ${escapeHtml(String(p.type || '').toUpperCase())}
                    </div>
                </div>
                <div class="client-actions">
                    <button type="button" class="clients-btn clients-btn-small" onclick="startEditProduct('${escapeHtml(p.id)}')">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button type="button" class="clients-btn clients-btn-small clients-btn-danger" onclick="deleteProduct('${escapeHtml(p.id)}')">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            `;
            listEl.appendChild(row);
        });
    }

    // 4. ABA ESTOQUE ATUAL (Visualização de Saldo)
    function renderStockLevels() {
        const listEl = document.getElementById('currentStockList');
        const products = getStockProducts();
        listEl.innerHTML = '';

        if (products.length === 0) {
            listEl.innerHTML = '<div class="clients-empty">Nenhum produto cadastrado.</div>';
            return;
        }

        products.sort((a, b) => a.name.localeCompare(b.name));

        products.forEach(p => {
            const currentStock = getProductStockLevel(p.name);
            const stockColor = currentStock > 0 ? '#0A7D2C' : '#d9534f';

            const row = document.createElement('div');
            row.className = 'client-row';
            row.innerHTML = `
                <div class="client-info">
                    <div class="client-name">
                        ${escapeHtml(p.name)}
                    </div>
                    <div class="client-phone">
                        Unidade: ${escapeHtml(p.unit)}
                    </div>
                </div>
                <div class="client-actions" style="font-size: 16px; font-weight: 800; color: ${stockColor};">
                    ${escapeHtml(currentStock)} ${escapeHtml(p.unit)}
                </div>
            `;
            listEl.appendChild(row);
        });
    }

    // 5. ABA NOVO / EDITAR
    const formNewProduct = document.getElementById('newProductForm');
    if (formNewProduct) {
        formNewProduct.addEventListener('submit', (e) => {
            e.preventDefault();
            
            const name = document.getElementById('newProductName').value.trim();
            const type = document.getElementById('newProductType').value;
            const unit = document.getElementById('newProductUnit').value;
            const ean = document.getElementById('newProductEAN').value.trim();

            if (!name) return alert('O nome é obrigatório.');

            let products = getStockProducts();

            if (editingProductId) {
                // Editar
                const index = products.findIndex(p => p.id === editingProductId);
                if (index > -1) {
                    const oldName = products[index].name;
                    if (oldName !== name) updateHistoryProductName(oldName, name);

                    products[index] = { ...products[index], name, type, unit, ean, updatedAt: new Date().toISOString() };
                    saveStockProducts(products);
                    alert('Atualizado com sucesso!');
                    cancelEditProduct();
                }
            } else {
                // Criar
                if (products.some(p => p.name.toLowerCase() === name.toLowerCase())) {
                    return alert('Já existe um produto com este nome.');
                }
                products.push({ id: Date.now().toString(), name, type, unit, ean, createdAt: new Date().toISOString() });
                saveStockProducts(products);
                alert('Cadastrado com sucesso!');
                formNewProduct.reset();
                showStockTab('cadastrados'); // Vai para a lista de gestão
            }
        });
    }

    window.deleteProduct = function(id) {
        if(!confirm('Tem certeza? O produto sumirá da lista, mas o histórico de notas fiscais permanece.')) return;
        let products = getStockProducts();
        products = products.filter(p => p.id !== id);
        saveStockProducts(products);
        renderRegisteredProducts();
    };

    window.startEditProduct = function(id) {
        const products = getStockProducts();
        const product = products.find(p => p.id === id);
        if (!product) return;

        editingProductId = id;
        document.getElementById('newProductName').value = product.name;
        document.getElementById('newProductType').value = product.type;
        document.getElementById('newProductUnit').value = product.unit || 'un';
        document.getElementById('newProductEAN').value = product.ean || '';

        const btn = document.querySelector('#newProductForm button[type="submit"]');
        if(btn) btn.innerText = 'Atualizar Produto';
        
        // Botão cancelar
        let cancelBtn = document.getElementById('btnCancelEditStock');
        if (!cancelBtn) {
            cancelBtn = document.createElement('button');
            cancelBtn.id = 'btnCancelEditStock';
            cancelBtn.type = 'button';
            cancelBtn.className = 'clients-btn clients-btn-ghost';
            cancelBtn.innerText = 'Cancelar';
            cancelBtn.style.marginLeft = '10px';
            cancelBtn.onclick = () => cancelEditProduct();
            document.querySelector('#newProductForm .clients-actions').appendChild(cancelBtn);
        }

        showStockTab('novo');
        document.querySelector('#tab-novo h2').innerText = 'Editar Produto';
    };

    window.cancelEditProduct = function(changeTab = true) {
        editingProductId = null;
        const form = document.getElementById('newProductForm');
        if(form) form.reset();
        
        const btn = document.querySelector('#newProductForm button[type="submit"]');
        if(btn) btn.innerText = 'Salvar Produto';
        
        const cancelBtn = document.getElementById('btnCancelEditStock');
        if(cancelBtn) cancelBtn.remove();
        document.querySelector('#tab-novo h2').innerText = 'Cadastrar Novo Item';

        if(changeTab) showStockTab('cadastrados');
    };

    function updateHistoryProductName(oldName, newName) {
        let history = getStockHistory();
        let changed = false;
        history = history.map(h => {
            if (h.productName === oldName) {
                changed = true;
                return { ...h, productName: newName };
            }
            return h;
        });
        if (changed) localStorage.setItem(STOCK_HISTORY_KEY, JSON.stringify(history));
    }

    // 6. ABA ENTRADA (Lógica de Validade)
    window.toggleExpiryInput = function() {
        const checkbox = document.getElementById('entryExpiryIndefinite');
        const dateInput = document.getElementById('entryExpiry');
        if(checkbox.checked) {
            dateInput.value = '';
            dateInput.disabled = true;
            dateInput.required = false;
        } else {
            dateInput.disabled = false;
            dateInput.required = true;
        }
    };

    function populateStockSelect() {
        const select = document.getElementById('entryProduct');
        const products = getStockProducts();
        
        select.innerHTML = '<option value="">Selecione o produto...</option>';
        products.forEach(p => {
            const option = document.createElement('option');
            option.value = p.name; 
            option.setAttribute('data-unit', p.unit || 'un');
            option.setAttribute('data-type', p.type); // Guardar tipo pra automação
            option.textContent = p.name;
            select.appendChild(option);
        });

        // Automação: Se for embalagem, marca "Indeterminado" automaticamente
        select.onchange = function() {
            const selectedOption = select.options[select.selectedIndex];
            const unit = selectedOption.getAttribute('data-unit');
            const type = selectedOption.getAttribute('data-type');
            
            // Label da quantidade
            const labelQty = document.querySelector('label[for="entryQuantity"]');
            if(labelQty && unit) labelQty.innerText = `Quantidade (${unit})`;
            
            // Lógica Validade
            const checkIndefinite = document.getElementById('entryExpiryIndefinite');
            if (type === 'embalagem' || type === 'limpeza' || type === 'outros') {
                checkIndefinite.checked = true;
            } else {
                checkIndefinite.checked = false;
            }
            toggleExpiryInput(); // Aplica o estado visual (disabled ou não)
        };
    }

    const formEntry = document.getElementById('stockEntryForm');
    if (formEntry) {
        formEntry.addEventListener('submit', (e) => {
            e.preventDefault();

            const select = document.getElementById('entryProduct');
            const productName = select.value;
            const unit = select.options[select.selectedIndex]?.getAttribute('data-unit') || 'un';
            
            const qty = parseFloat(document.getElementById('entryQuantity').value);
            const cost = parseFloat(document.getElementById('entryCost').value);
            const invoice = document.getElementById('entryInvoice').value.trim();
            
            // Lógica data
            const isIndefinite = document.getElementById('entryExpiryIndefinite').checked;
            let expiry = 'Indeterminado';
            if (!isIndefinite) {
                expiry = document.getElementById('entryExpiry').value; // Formato YYYY-MM-DD
            }

            if (!productName || !qty || isNaN(cost) || !invoice) return alert('Preencha todos os campos obrigatórios.');
            if (!isIndefinite && !expiry) return alert('Informe a data de validade.');

            const history = getStockHistory();

            if (editingEntryId) {
                // --- MODO EDIÇÃO ---
                const index = history.findIndex(h => h.id === editingEntryId);
                if (index > -1) {
                    // Mantém a data original de criação, mas atualiza o resto
                    history[index] = {
                        ...history[index],
                        productName, unit, quantity: qty, cost, invoice, expiry
                    };
                    localStorage.setItem(STOCK_HISTORY_KEY, JSON.stringify(history));
                    alert('Entrada atualizada com sucesso!');
                    cancelEditEntry(); // Sai do modo edição
                }
            } else {
                // --- MODO NOVO ---
                history.push({
                    id: Date.now().toString(),
                    productName, unit, quantity: qty, cost, invoice, expiry,
                    date: new Date().toISOString()
                });
                localStorage.setItem(STOCK_HISTORY_KEY, JSON.stringify(history));
                alert('Entrada registrada!');
                formEntry.reset();
                
                // Reseta visual da data
                document.getElementById('entryExpiryIndefinite').checked = false;
                toggleExpiryInput();
            }

            // Atualiza tudo
            if (typeof updateFinancialReport === 'function') updateFinancialReport();
            showStockTab('historico');
        });
    }

    function renderStockHistory() {
        const tbody = document.getElementById('stockHistoryList');
        const history = getStockHistory();
        tbody.innerHTML = '';

        if (history.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding: 20px;">Nenhuma movimentação registrada.</td></tr>';
            return;
        }
        
        // Ordena: Mais recente primeiro
        history.sort((a, b) => new Date(b.date) - new Date(a.date));

        history.forEach(h => {
            // Formata Data Validade
            let expiryDisplay = h.expiry;
            if (h.expiry !== 'Indeterminado' && h.expiry && h.expiry !== 'N/A') {
                const parts = h.expiry.split('-'); 
                if (parts.length === 3) expiryDisplay = `${parts[2]}/${parts[1]}/${parts[0]}`;
            }

            // Define exibição de custo
            const costDisplay = h.cost ? `R$ ${parseFloat(h.cost).toFixed(2)}` : '-';
            const costColor = h.cost > 0 ? '#D32F2F' : '#666'; 

            // Botões de Ação (Só mostra editar se NÃO for venda automática)
            let actionBtns = '';
            if (h.invoice !== 'VENDA AUTOMÁTICA') {
                actionBtns = `
                    <button class="clients-btn clients-btn-small" onclick="startEditEntry('${escapeHtml(h.id)}')" title="Editar">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button class="clients-btn clients-btn-small clients-btn-danger" onclick="deleteStockEntry('${escapeHtml(h.id)}')" title="Excluir">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                `;
            } else {
                actionBtns = `<small style="color:#999; font-style:italic;">Sistema</small>`;
            }

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${escapeHtml(h.productName)}</strong></td>
                <td>${escapeHtml(h.quantity)} <small>${escapeHtml(h.unit || 'un')}</small></td>
                <td style="color: ${costColor}; font-weight:bold;">${costDisplay}</td>
                <td>${escapeHtml(expiryDisplay)}</td>
                <td><small>${escapeHtml(h.invoice)}</small></td>
                <td>${new Date(h.date).toLocaleDateString('pt-BR')}</td>
                <td><div style="display:flex; gap:5px;">${actionBtns}</div></td>
            `;
            tbody.appendChild(tr);
        });
    }

    window.deleteStockEntry = function(id) {
        if (!confirm('Tem certeza que deseja apagar este registro de entrada? Isso afetará o saldo financeiro.')) return;
        
        let history = getStockHistory();
        history = history.filter(h => h.id !== id);
        localStorage.setItem(STOCK_HISTORY_KEY, JSON.stringify(history));
        
        renderStockHistory();
        if (typeof updateFinancialReport === 'function') updateFinancialReport();
    };

    window.startEditEntry = function(id) {
        const history = getStockHistory();
        const entry = history.find(h => h.id === id);
        if (!entry) return;

        editingEntryId = id;

        // Vai para a aba de formulário
        showStockTab('entrada');

        // Preenche os campos
        const select = document.getElementById('entryProduct');
        select.value = entry.productName;
        // Dispara evento manual para atualizar a unidade visualmente
        select.dispatchEvent(new Event('change'));

        document.getElementById('entryQuantity').value = entry.quantity;
        document.getElementById('entryCost').value = entry.cost;
        document.getElementById('entryInvoice').value = entry.invoice;

        // Lógica Validade no Edit
        const checkIndefinite = document.getElementById('entryExpiryIndefinite');
        const dateInput = document.getElementById('entryExpiry');
        
        if (entry.expiry === 'Indeterminado') {
            checkIndefinite.checked = true;
            dateInput.value = '';
        } else {
            checkIndefinite.checked = false;
            dateInput.value = entry.expiry;
        }
        toggleExpiryInput();

        // Muda o texto do botão
        const btn = document.querySelector('#stockEntryForm button[type="submit"]');
        if (btn) {
            btn.innerText = 'Atualizar Entrada';
            btn.classList.add('clients-btn-warning'); // opcional, se existir estilo
        }

        // Adiciona botão cancelar
        let cancelBtn = document.getElementById('btnCancelEditEntry');
        if (!cancelBtn) {
            cancelBtn = document.createElement('button');
            cancelBtn.id = 'btnCancelEditEntry';
            cancelBtn.type = 'button';
            cancelBtn.className = 'clients-btn clients-btn-ghost';
            cancelBtn.innerText = 'Cancelar Edição';
            cancelBtn.style.marginLeft = '10px';
            cancelBtn.onclick = () => cancelEditEntry();
            const actions = document.querySelector('#stockEntryForm .clients-actions');
            if (actions) actions.appendChild(cancelBtn);
        }
        
        // Atualiza título do card
        const titleEl = document.querySelector('#tab-entrada h2');
        if (titleEl) titleEl.innerText = 'Editando Nota Fiscal';
    };

    window.cancelEditEntry = function() {
        editingEntryId = null;
        const form = document.getElementById('stockEntryForm');
        if (form) form.reset();
        
        const btn = document.querySelector('#stockEntryForm button[type="submit"]');
        if (btn) {
            btn.innerText = 'Confirmar Entrada';
            btn.classList.remove('clients-btn-warning');
        }

        const cancelBtn = document.getElementById('btnCancelEditEntry');
        if (cancelBtn) cancelBtn.remove();

        const titleEl = document.querySelector('#tab-entrada h2');
        if (titleEl) titleEl.innerText = 'Registrar Entrada (Nota Fiscal)';
        
        // Reseta validade visual
        document.getElementById('entryExpiryIndefinite').checked = false;
        toggleExpiryInput();
        
        showStockTab('historico');
    };

        /* --- MÓDULO DE FUNCIONÁRIOS --- */
    
    const EMPLOYEES_KEY = 'pizzacore.employees.v1';
    let editingEmpId = null;

    // 1. Carregar Dados
    function getEmployees() {
        return JSON.parse(localStorage.getItem(EMPLOYEES_KEY)) || [];
    }

    function saveEmployees(data) {
        localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(data));
    }

    // 2. Renderizar Lista
    function renderEmployees() {
        const list = document.getElementById('employeeList');
        const countEl = document.getElementById('empCount');
        const employees = getEmployees();
        
        if(!list) return;
        list.innerHTML = '';
        if(countEl) countEl.innerText = employees.length;

        if (employees.length === 0) {
            list.innerHTML = '<div class="clients-empty">Nenhum funcionário cadastrado.</div>';
            return;
        }

        // Ordenar por nome
        employees.sort((a, b) => a.name.localeCompare(b.name));

        employees.forEach(emp => {
            const row = document.createElement('div');
            row.className = 'client-row';
            
            // Ícone baseado no cargo
            let icon = 'user';
            let roleLabel = emp.role;
            if(emp.role === 'entregador') { icon = 'motorcycle'; roleLabel = 'Entregador'; }
            if(emp.role === 'pizzaiolo') { icon = 'fire-burner'; roleLabel = 'Pizzaiolo'; }
            if(emp.role === 'atendente') { icon = 'headset'; roleLabel = 'Atendente'; }
            if(emp.role === 'gerente') { icon = 'user-tie'; roleLabel = 'Gerente'; }

            const salaryDisplay = emp.salary ? `R$ ${parseFloat(emp.salary).toFixed(2)}` : '-';

            row.innerHTML = `
                <div class="client-info">
                    <div class="client-name">
                        <i class="fa-solid fa-${icon}" style="color: #666; margin-right:8px; width:20px; text-align:center;"></i>
                        ${escapeHtml(emp.name)}
                    </div>
                    <div class="client-phone" style="display:flex; justify-content:space-between; width:100%; padding-right:10px;">
                        <span>${escapeHtml(String(roleLabel || '').toUpperCase())}</span>
                        <span style="color:#0A7D2C; font-weight:bold;">${salaryDisplay}</span>
                    </div>
                    <div style="font-size:11px; color:#888; margin-left:32px;">${escapeHtml(emp.phone || '')}</div>
                </div>
                <div class="client-actions">
                    <button type="button" class="clients-btn clients-btn-small" onclick="startEmployeeEdit('${escapeHtml(emp.id)}')">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button type="button" class="clients-btn clients-btn-small clients-btn-danger" onclick="deleteEmployee('${escapeHtml(emp.id)}')">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            `;
            list.appendChild(row);
        });
    }

    // 3. Inicializar Formulário
    function initEmployees() {
        const form = document.getElementById('employeeForm');
        if(!form) return;

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = document.getElementById('empName').value.trim();
            const role = document.getElementById('empRole').value;
            const salary = document.getElementById('empSalary').value;
            const phone = document.getElementById('empPhone').value;

            if(!name) return alert('Nome é obrigatório.');

            let employees = getEmployees();

            if(editingEmpId) {
                // Editar
                const index = employees.findIndex(e => e.id === editingEmpId);
                if(index > -1) {
                    employees[index] = { ...employees[index], name, role, salary, phone, updatedAt: new Date().toISOString() };
                    saveEmployees(employees);
                    alert('Funcionário atualizado!');
                    cancelEmployeeEdit();
                }
            } else {
                // Criar
                const newEmp = {
                    id: Date.now().toString(),
                    name, role, salary, phone,
                    createdAt: new Date().toISOString()
                };
                employees.push(newEmp);
                saveEmployees(employees);
                alert('Funcionário cadastrado!');
                form.reset();
                renderEmployees();
            }
        });
        
        renderEmployees();
    }

    // 4. Ações (Editar / Excluir / Cancelar)
    window.deleteEmployee = function(id) {
        if(!confirm('Remover este funcionário da equipe?')) return;
        const list = getEmployees().filter(e => e.id !== id);
        saveEmployees(list);
        if(editingEmpId === id) cancelEmployeeEdit();
        renderEmployees();
    };

    window.startEmployeeEdit = function(id) {
        const emp = getEmployees().find(e => e.id === id);
        if(!emp) return;

        editingEmpId = id;
        document.getElementById('empName').value = emp.name;
        document.getElementById('empRole').value = emp.role;
        document.getElementById('empSalary').value = emp.salary || '';
        document.getElementById('empPhone').value = emp.phone || '';

        document.getElementById('empFormTitle').innerText = 'Editar Colaborador';
        document.getElementById('empSaveBtn').innerText = 'Atualizar Dados';
        document.getElementById('empCancelBtn').style.display = 'inline-flex';
    };

    window.cancelEmployeeEdit = function() {
        editingEmpId = null;
        document.getElementById('employeeForm').reset();
        document.getElementById('empFormTitle').innerText = 'Cadastrar Colaborador';
        document.getElementById('empSaveBtn').innerText = 'Salvar Ficha';
        document.getElementById('empCancelBtn').style.display = 'none';
    };

        async function checkSession() {
            const user = await checkAuth();
            if (!user) {
                window.location.href = 'login.html';
                return;
            }
            if (typeof initStoreAdmin === 'function') initStoreAdmin();
        }

        async function logout() {
            const { error } = await supabaseClient.auth.signOut();
            if (error) {
                alert('Erro ao sair: ' + error.message);
            } else {
                window.location.href = 'login.html';
            }
        }

        checkSession();
    
