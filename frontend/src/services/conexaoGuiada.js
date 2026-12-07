/**
 * O link guiado e o que ele carrega.
 *
 * ── Por que existe uma página guiada
 *
 * Enquanto o app da Meta está em desenvolvimento, só conta com papel de
 * TESTADOR consegue autorizá-lo. O link de autorização cru cai direto no
 * Instagram, e ali a conta que não é testadora recebe um erro que não diz o que
 * faltou — a pessoa fica tentando de novo sem saber que o passo que falta é
 * aceitar um convite.
 *
 * O link guiado aponta para uma página nossa que mostra os dois passos na ordem
 * certa. É o que transforma um erro sem explicação numa instrução.
 *
 * ── Por que num módulo, e não dentro do componente
 *
 * Duas razões. A do lint: exportar função de um arquivo de componente quebra o
 * fast refresh do Vite. A que importa: o que este arquivo decide — o que pode
 * virar `state` de OAuth, e como o link é montado — é verificável sozinho, e
 * dentro de um componente não seria.
 */

/**
 * Só o que pode virar `state` de OAuth com segurança.
 *
 * O valor vai numa requisição e volta assinado pelo servidor. Recusar o que não
 * é 'new' nem um UUID evita levar texto de fora até lá; e um id inventado
 * falharia no callback de um jeito que ninguém ligaria ao endereço colado.
 *
 * Cai em 'new' em vez de lançar: uma conta nova é o caso mais comum e o mais
 * inofensivo — no pior caso a pessoa conecta uma conta a mais, em vez de a tela
 * não abrir.
 */
export function contaValida(valor) {
  const v = String(valor ?? '').trim();
  if (v === 'new' || v === '') return 'new';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : 'new';
}

/**
 * O endereço da página guiada.
 *
 * `origem` vem de `window.location.origin` e não de variável de ambiente: o
 * link tem de apontar para o mesmo endereço por onde a tela está sendo
 * acessada. Com uma variável, um build de produção servido de outro domínio
 * mandaria a pessoa para localhost.
 *
 * @param {string} origem — normalmente `window.location.origin`
 * @param {string} [conta] — id da conta a reconectar, ou 'new'
 * @param {string} [metaAppId]
 * @param {string} [dono] — o usuário, assinado pelo servidor (GET /oauth/dono).
 *   A página guiada abre sem login no painel; é por ele que a conta conectada
 *   cai no painel de quem gerou o link.
 */
export function montarLinkGuiado(origem, conta = 'new', metaAppId = '', dono = '') {
  const p = new URLSearchParams({ conta: contaValida(conta) });
  if (dono) p.set('d', String(dono));
  /* Só entra se houver App escolhido: `app=` vazio na URL não significa nada e
     ainda faria o servidor procurar um MetaApp de id vazio. */
  const app = String(metaAppId ?? '').trim();
  if (app) p.set('app', app);
  return `${String(origem ?? '').replace(/\/$/, '')}/conectar?${p.toString()}`;
}

/**
 * Quantos segundos a página guiada espera antes de autorizar sozinha.
 *
 * Não é zero por um motivo: quem abre o link SEM ter aceitado o convite
 * precisa de uma janela para dizer isso e voltar para os dois passos. Quatro
 * segundos dá para ler a frase e clicar; e para a automação, que é quem abre
 * este link em série, são quatro segundos sem ninguém na frente da tela.
 */
export const SEGUNDOS_ATE_CONECTAR = 4;

/**
 * Se a página guiada deve começar a autorização sozinha.
 *
 * O link guiado é colado por uma automação no navegador do perfil, uma conta
 * por vez. Pedir um clique ali é pedir uma pessoa no fim de um fluxo que existe
 * para não ter nenhuma — e o clique não decide nada: o botão do passo 2 e o
 * atalho "Conectar direto" chamam a MESMA função, com os mesmos argumentos.
 *
 * Começa sozinha só quando o link veio do painel, isto é quando traz o dono
 * assinado (`d`). Sem dono não há painel para onde mandar a conta, e o modal
 * do painel não passa por esta página.
 *
 * Não começa quando a conta já conectou (`ok`), nem quando a própria tela pediu
 * os passos de volta (`passos=1`) — é o que o botão de cancelar grava na URL,
 * para que recarregar a página não recomece a contagem.
 */
export function comecaSozinho({ dono = '', ok = '', passos = '' } = {}) {
  if (String(ok ?? '').trim()) return false;
  if (String(passos ?? '').trim() === '1') return false;
  return Boolean(String(dono ?? '').trim());
}
