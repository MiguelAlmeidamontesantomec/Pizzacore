// Configuração central do Supabase (projeto "Pizza core").
// Esta é a ÚNICA fonte da URL e da chave publicável: todas as páginas
// (login, cadastro, recuperação de senha e dashboard) carregam este
// arquivo depois do supabase-js e usam `supabaseClient` / `checkAuth`.
// A chave publicável é pública por natureza (vai no cliente web);
// quem protege os dados é o RLS por usuário no banco.
const SUPABASE_URL = 'https://mkysdxqdkbhaeqzlmixw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_CKphalBQhWoCx6wp7CBxOQ_KIUzWblD';

// Inicializa o cliente com um nome único para evitar erros de 'undefined'
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/**
 * Função para proteger páginas privadas.
 * Se o usuário não estiver logado, ele é expulso para a página de login.
 */
async function checkAuth() {
    const { data: { user }, error } = await supabaseClient.auth.getUser();

    // Se houver erro ou não houver usuário logado
    if (error || !user) {
        // Só redireciona se não estivermos na página de login ou cadastro
        const path = window.location.pathname;
        if (!path.includes('login.html') && !path.includes('signup.html')) {
            window.location.href = 'login.html';
        }
    }
    return user;
}
