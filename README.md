# PizzaCore 🍕

Sistema de gestão e pedidos para pizzarias, feito em HTML, CSS e JavaScript puro (sem framework e sem etapa de build), com Supabase como backend e deploy na Vercel.

**No ar:** https://pizzacore.vercel.app

## O que ele faz

### Loja do cliente (sem cadastro)
- Cardápio por pizzaria, acessado por link próprio (`loja.html?loja=<slug>`)
- Pedido em etapas: sabores (Broto/Grande) → revisão → entrega ou retirada no balcão
- Endereço com CEP e preenchimento automático (rua, bairro, cidade, UF)
- Forma de pagamento escolhida antes de finalizar
- Ao finalizar, o pedido cai no dashboard da pizzaria **e** abre o WhatsApp com a mensagem pronta — o cliente não fica preso a uma conta

### Dashboard do dono
- Cadastro da pizzaria do zero no primeiro acesso (nome, slug, WhatsApp, regras de entrega)
- Cardápio e adicionais próprios por loja, com fotos dos sabores e avatar da pizzaria
- Pedidos em kanban (atendimento → preparo → entregue / cancelado), incluindo os que vêm do site
- Clientes, receitas/fichas técnicas, estoque com histórico de movimentações e funcionários
- Baixa automática de ingredientes ao criar pedido, com aviso quando falta estoque e estorno ao cancelar/excluir
- Relatório financeiro: vendas, gastos de estoque e saldo
- Exclusão segura da conta (senha + confirmação), removendo loja, dados e imagens do dono

## Como funciona por dentro

- **Front-end:** páginas estáticas (`login.html`, `dashboard.html`, `loja.html` etc.) servidas pela Vercel, sem build.
- **Backend:** Supabase (Postgres + Auth + Storage). Cada dono só enxerga os próprios dados, garantido por Row Level Security (RLS) em todas as tabelas.
- **Pedido do site:** entra por uma função pública validada no servidor (preços conferidos contra o cardápio da loja, proteção contra pedido duplicado) — o navegador do cliente nunca escreve direto nas tabelas.
- **Sincronização:** o dashboard usa `localStorage` como cache e sincroniza com o Supabase (`pizzacore-sync.js`), então os dados não se perdem ao trocar de aparelho.
- **Imagens:** fotos padrão dos sabores e imagens de cada pizzaria ficam no Supabase Storage, com escrita isolada por dono.
- **E-mails:** templates próprios de confirmação e recuperação de senha em `email-templates/`.

## Estrutura do projeto

```
├── login.html / signup.html / forgot-password.html / reset-password.html
├── dashboard.html + dashboard.js      # painel do dono
├── loja.html                          # loja pública do cliente
├── loja-admin.js                      # cadastro e gestão da loja/cardápio
├── pizzacore-sync.js                  # sincronização localStorage ↔ Supabase
├── receita.js                         # receitas/fichas técnicas
├── supabase-client.js                 # configuração única do Supabase
├── email-templates/                   # e-mails de confirmação e senha
├── supabase/migrations/               # schema, RLS e funções do banco
└── vercel.json                        # rotas e cabeçalhos de cache
```

## Rodando localmente

Como não há build, basta servir a pasta com qualquer servidor estático:

```bash
npx serve .
# ou
python3 -m http.server 8000
```

Para usar seu próprio backend, crie um projeto no Supabase, aplique as migrations de `supabase/migrations/` e ajuste a URL e a chave pública em `supabase-client.js`.

## Estado atual

- Loja e dashboard publicados e testados de ponta a ponta (cadastro de pizzaria, pedido do site caindo no dashboard, isolamento entre lojas).
- Pendente para produção com clientes reais: remetente de e-mail definitivo (domínio verificado ou SMTP próprio) e confirmação de WhatsApp/preços reais de cada pizzaria.
