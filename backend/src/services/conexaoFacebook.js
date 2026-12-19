'use strict';

/**
 * Conectar contas pelo Facebook / Business Manager (API do Instagram com
 * Login do Facebook).
 *
 * Um token do Facebook — do perfil que autorizou no Login do Facebook, ou do
 * usuário do sistema do BM colado no painel — enxerga as Páginas a que dá
 * acesso, e cada Página pode ter UMA conta profissional do Instagram ligada.
 * Daqui sai a lista dessas contas, e cada uma vira (ou atualiza) uma linha em
 * `accounts`, com a sua cópia do token. A partir daí a conta publica e mede
 * como qualquer outra: o cliente da API (instagramAPI.js) vê o token "EAA…" e
 * fala com graph.facebook.com.
 *
 * A conexão fica guardada (conexoes_facebook) para "Buscar contas novas":
 * uma Página nova no BM aparece no painel sem autorizar de novo.
 *
 * Onde a lista vem:
 *   /me/accounts                      Páginas em que o perfil tem função
 *   /me/businesses → owned_pages,     Páginas do BM (precisa business_management;
 *                    client_pages     sem ela, segue só com as de cima)
 */

const config = require('../config');
const graph = require('./instagramAPI');
const metaApps = require('../repos/metaApps');
const conexoes = require('../repos/conexoesFacebook');
const accounts = require('../repos/accounts');
const { signState } = require('./csrfState');
const { broadcast } = require('../events/broadcaster');
const { sql } = require('../db');

/** O `alvo` do state que marca um retorno do Login do Facebook. */
const ALVO = 'facebook';

const ESCOPOS = [
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_comments',
  'instagram_manage_insights',
  'pages_show_list',
  'pages_read_engagement',
  'business_management',
];
/* Sem estas o token não lista as contas ou não publica. As outras faltando
   viram aviso, não bloqueio. */
const ESCOPOS_ESSENCIAIS = ['instagram_basic', 'instagram_content_publish', 'pages_show_list'];
/* Com config_id (login unificado), quem decide as permissões é a configuração
   cadastrada na Meta, não `ESCOPOS` — e ela não inclui `pages_show_list` (não
   tem Página nesse fluxo). Conferir contra a lista de cima acusaria falta de
   uma permissão que nunca foi pedida. */
const ESCOPOS_ESSENCIAIS_UNIFICADO = ['instagram_basic', 'instagram_content_publish'];

const CAMPOS_IG = 'id,username,name,profile_picture_url,followers_count,follows_count,media_count';
const CAMPOS_PAGINA = `id,name,instagram_business_account{${CAMPOS_IG}}`;
const MAX_PAGINAS_DA_LISTA = 20; // 20 × 100 itens: mais que qualquer BM real

/** Todas as páginas de uma listagem da Graph (segue o `paging.next`). */
async function todas(caminho, params, token) {
  const itens = [];
  let resposta = await graph.get(caminho, { limit: 100, ...params }, token);
  for (let i = 0; i < MAX_PAGINAS_DA_LISTA; i += 1) {
    itens.push(...(resposta?.data || []));
    const proxima = resposta?.paging?.next;
    if (!proxima) break;
    resposta = await graph.get(proxima, {}, token);
  }
  return itens;
}

/**
 * As contas do Instagram que este token alcança.
 * @returns {Promise<{contas: object[], semInstagram: string[], avisos: string[]}>}
 */
async function descobrir(token) {
  const contas = new Map();
  const semInstagram = new Map();
  const avisos = [];

  const anotar = (pagina, negocio) => {
    const ig = pagina?.instagram_business_account;
    if (!ig?.id) {
      if (pagina?.id && !semInstagram.has(pagina.id)) semInstagram.set(pagina.id, pagina.name || pagina.id);
      return;
    }
    semInstagram.delete(pagina.id);
    const id = String(ig.id);
    const atual = contas.get(id);
    contas.set(id, {
      igUserId: id,
      username: ig.username || atual?.username || '',
      name: ig.name || ig.username || atual?.name || '',
      avatarUrl: ig.profile_picture_url || atual?.avatarUrl || '',
      followers: ig.followers_count ?? atual?.followers ?? null,
      following: ig.follows_count ?? atual?.following ?? null,
      postsCount: ig.media_count ?? atual?.postsCount ?? null,
      paginaId: String(pagina.id),
      paginaNome: pagina.name || '',
      negocioNome: negocio?.name || atual?.negocioNome || '',
    });
  };

  for (const p of await todas('/me/accounts', { fields: CAMPOS_PAGINA }, token)) anotar(p, null);

  let negocios = [];
  try {
    negocios = await todas('/me/businesses', { fields: 'id,name' }, token);
  } catch (err) {
    avisos.push(`Não deu para listar os Business Managers (${err.message}). Vieram só as Páginas em que o perfil tem acesso direto.`);
  }
  for (const n of negocios) {
    for (const aresta of ['owned_pages', 'client_pages']) {
      try {
        for (const p of await todas(`/${n.id}/${aresta}`, { fields: CAMPOS_PAGINA }, token)) anotar(p, n);
      } catch (err) {
        if (aresta === 'owned_pages') avisos.push(`BM "${n.name || n.id}": não deu para ler as Páginas (${err.message}).`);
      }
    }
  }

  return { contas: [...contas.values()], semInstagram: [...semInstagram.values()], avisos };
}

/**
 * As contas do Instagram de um login UNIFICADO (config_id — Login do Facebook
 * para Empresas / API do Instagram com login unificado). Esse fluxo não passa
 * por Página nenhuma: a pessoa escolhe o portfólio de negócios e as contas do
 * Instagram direto na tela de autorização, e o token (de usuário do sistema de
 * integração) já enxerga só o que ela compartilhou. `/me/accounts` (Páginas)
 * não existe pra esse tipo de token — por isso `descobrir()` não serve aqui;
 * a Meta tem um endpoint próprio para isto: `/me/assigned_instagram_accounts`.
 */
async function descobrirUnificado(token) {
  const contas = [];
  for (const c of await todas('/me/assigned_instagram_accounts', { fields: CAMPOS_IG }, token)) {
    if (!c?.id) continue;
    contas.push({
      igUserId: String(c.id),
      username: c.username || '',
      name: c.name || c.username || '',
      avatarUrl: c.profile_picture_url || '',
      followers: c.followers_count ?? null,
      following: c.follows_count ?? null,
      postsCount: c.media_count ?? null,
      paginaId: '',
      paginaNome: '',
      negocioNome: '',
    });
  }
  return { contas, semInstagram: [], avisos: [] };
}

/**
 * Páginas vieram, conta do Instagram nenhuma: o porquê, perguntado à Meta.
 * Ou a autorização não incluiu as contas do Instagram (o Login do Facebook
 * para Empresas libera permissão por ativo, e passar direto pela tela não
 * marca nenhuma), ou as Páginas não têm Instagram ligado.
 * @returns {Promise<string|null>} o aviso para o painel
 */
async function explicarSemInstagram(token, achadas, metaAppId, usuarioId) {
  if (achadas.contas.length || !achadas.semInstagram.length) return null;
  const app = await metaApps.credenciaisDoFacebook(metaAppId, usuarioId).catch(() => null);
  const info = app && !app.erro ? await graph.depurarToken(token, app) : null;
  const caminho = 'No Facebook: Configurações → Integrações comerciais → o app → Ver e editar → marque as contas do Instagram (de preferência "atuais e futuras") e salve. Depois, "Buscar contas novas".';
  if (info?.escopos?.length && !info.escopos.includes('instagram_basic')) {
    return `O Facebook não deu ao app a permissão de ver contas do Instagram (instagram_basic). ${caminho}`;
  }
  const ig = info?.granulares?.find(g => g.escopo === 'instagram_basic');
  if (ig && !ig.alvos.length) {
    return `O Facebook liberou ${achadas.semInstagram.length} Página(s), mas nenhuma conta do Instagram para o app. ${caminho}`;
  }
  return 'Estas Páginas não têm conta do Instagram ligada (ou a conta não é profissional). No app do Instagram, em cada conta: Editar perfil → Página → escolha a Página dela. Se as contas já estão ligadas, confira em Integrações comerciais se elas foram liberadas para o app.';
}

// ── Autorização ──────────────────────────────────────────────────────────────

async function credenciais(metaAppId, usuarioId) {
  const app = await metaApps.credenciaisDoFacebook(metaAppId, usuarioId);
  if (!app) throw new Error('Nenhum App Meta cadastrado — cadastre na página API Meta antes de conectar.');
  if (app.erro) throw new Error(app.erro);
  return app;
}

/**
 * URL do Login do Facebook. Com a configuração do "Login do Facebook para
 * Empresas" cadastrada (config_id), as permissões vêm dela; sem, vão por escopo.
 */
async function urlDeAutorizacao({ metaAppId = null, usuarioId, exigirUnificado = false }) {
  if (!usuarioId) throw new Error('urlDeAutorizacao: usuário obrigatório');
  const app = await credenciais(metaAppId, usuarioId);
  const state = signState(`${ALVO}__mapp_${app.id}__dono_${usuarioId}`);

  let modelo;
  if (app.loginUrlTemplate) {
    try { modelo = new URL(app.loginUrlTemplate); } catch { throw new Error('A URL de login salva para este app está inválida — edite o app em API Meta e cole a URL de novo.'); }
  }
  const configIdDoLink = modelo?.searchParams.get('config_id');
  const configId = exigirUnificado ? configIdDoLink || app.configId : app.configId;
  if (exigirUnificado && !/^\d+$/.test(configId || '')) {
    throw new Error('Em API Meta, edite este app e preencha Config ID do Login Unificado com o ID de uma configuração compatível com Instagram.');
  }
  if (exigirUnificado && configIdDoLink && modelo.searchParams.get('client_id') !== app.appId) {
    throw new Error('A URL de login salva pertence a outro Meta App ID. Em API Meta, cole a URL gerada para este app ou use o Config ID dele.');
  }

  // Um link clássico antigo não deve substituir a configuração unificada cadastrada.
  if (modelo && !exigirUnificado && (configIdDoLink || !app.configId)) {
    modelo.searchParams.set('redirect_uri', config.oauthRedirectUri);
    modelo.searchParams.set('state', state);
    if (!modelo.searchParams.get('response_type')) modelo.searchParams.set('response_type', 'code');
    if (configIdDoLink) modelo.searchParams.set('prompt', 'login');
    return { url: modelo.toString(), metaAppId: app.id };
  }

  const params = new URLSearchParams({
    client_id: app.appId,
    redirect_uri: config.oauthRedirectUri,
    response_type: 'code',
    state,
  });
  if (configId) {
    params.set('config_id', configId);
    if (exigirUnificado) params.set('display', 'popup');
    // A sessão do Facebook pode ocultar a opção de entrar pelo Instagram.
    params.set('prompt', 'login');
    params.set('override_default_response_type', 'true');
    /* Com config_id, a própria Meta (no "URL de login" que ela mostra em
       Login do Facebook para Empresas → Configurações) usa o endereço SEM
       versão — /dialog/oauth, não /v25.0/dialog/oauth. Apps novos (só com o
       login unificado, sem o produto clássico Facebook Login) recusam a
       autorização com "Invalid platform app" quando o caminho vem com
       versão; o sem versão é o que a própria Meta gera e funciona. */
    return { url: `https://www.facebook.com/dialog/oauth?${params}`, metaAppId: app.id };
  }
  params.set('scope', ESCOPOS.join(','));
  return { url: `https://www.facebook.com/${graph.VERSAO}/dialog/oauth?${params}`, metaAppId: app.id };
}

/** Quem é o dono do token e por quanto tempo ele vale. */
async function identificar(token, app, { unificado = false } = {}) {
  const quem = await graph.get('/me', { fields: 'id,name' }, token);
  const info = await graph.depurarToken(token, app);
  if (info && !info.valido) throw new Error('A Meta diz que este token não é mais válido. Gere um novo.');
  const essenciais = unificado ? ESCOPOS_ESSENCIAIS_UNIFICADO : ESCOPOS_ESSENCIAIS;
  const faltam = info?.escopos?.length ? essenciais.filter(e => !info.escopos.includes(e)) : [];
  return {
    fbId: String(quem?.id || ''),
    nome: quem?.name || '',
    tipo: info?.tipo === 'SYSTEM_USER' ? 'sistema' : (info?.tipo === 'USER' ? 'login' : null),
    expiraEm: info ? info.expiraEm : undefined,
    faltam,
  };
}

// ── Gravar as contas ─────────────────────────────────────────────────────────

/** Uma conta encontrada → linha em `accounts` (nunca duplica, nunca toma a de outro usuário). */
async function gravarConta(c, conexao) {
  const minhas = accounts.de(conexao.usuarioId);
  const mesma = await accounts.findOne({ igUserId: c.igUserId });
  if (mesma && mesma.usuarioId !== conexao.usuarioId) {
    throw new Error('já está conectada por outro usuário da plataforma');
  }
  const campos = {
    accessToken: conexao.token,
    tokenExpiresAt: conexao.expiraEm || null,
    igUserId: c.igUserId,
    metaAppId: conexao.metaAppId || null,
    conexaoFacebookId: conexao.id,
    fbPageId: c.paginaId || '',
    fbPageNome: c.paginaNome || '',
    negocioNome: c.negocioNome || '',
    username: c.username || c.igUserId,
    name: c.name || c.username || c.igUserId,
    ...(c.followers !== null && c.followers !== undefined ? { followers: c.followers } : {}),
    ...(c.following !== null && c.following !== undefined ? { following: c.following } : {}),
    ...(c.postsCount !== null && c.postsCount !== undefined ? { postsCount: c.postsCount } : {}),
    status: 'ativa',
  };
  if (!mesma) {
    const conta = await minhas.insert({ ...campos, healthStatus: 'ativa', lastError: '' });
    return { conta, nova: true };
  }
  /* Conta que já existia: o token novo resolve token vencido e conta pessoal
     (só conta profissional chega por aqui). Restrição e verificação do
     Instagram ficam — o token não muda isso, e a sincronização confere. */
  const resolveSaude = ['token_invalido', 'conta_pessoal'].includes(mesma.healthStatus);
  const conta = await minhas.update(mesma.id, {
    ...campos,
    ...(resolveSaude ? { healthStatus: 'ativa', lastError: '' } : {}),
  });
  return { conta, nova: false };
}

/**
 * Busca as contas desta conexão e grava. `igIds` limita às escolhidas na
 * prévia; `soNovas` (a busca automática) não toca nas que já estão no painel.
 * @returns {Promise<object>} resumo para o painel
 */
async function importar(conexao, { igIds = null, soNovas = false, unificado = false } = {}) {
  const resumo = { conectadas: [], atualizadas: [], ignoradas: [], semInstagram: [], avisos: [] };
  let achadas;
  try {
    achadas = await (unificado ? descobrirUnificado : descobrir)(conexao.token);
  } catch (err) {
    await conexoes.atualizar(conexao.id, { ultimaBusca: new Date(), ultimoErro: err.message }, conexao.usuarioId).catch(() => {});
    throw new Error(`A Meta recusou a busca das contas: ${err.message}`, { cause: err });
  }
  const filtro = Array.isArray(igIds) ? new Set(igIds.map(String)) : null;
  resumo.semInstagram = achadas.semInstagram;
  resumo.avisos = achadas.avisos;
  /* `explicarSemInstagram` lê Páginas — não existe Página no login unificado,
     então a pergunta nem faz sentido aqui (se não veio conta, a pessoa só não
     compartilhou nenhuma na tela de autorização). */
  if (!soNovas && !unificado) {
    const porque = await explicarSemInstagram(conexao.token, achadas, conexao.metaAppId, conexao.usuarioId).catch(() => null);
    if (porque) resumo.avisos.unshift(porque);
  }

  const jaExistem = soNovas && achadas.contas.length
    ? new Set((await sql`select ig_user_id from accounts where ig_user_id = any(${achadas.contas.map(c => c.igUserId)})`).map(r => r.igUserId))
    : new Set();

  const gravadas = [];
  for (const c of achadas.contas) {
    if (filtro && !filtro.has(c.igUserId)) continue;
    if (jaExistem.has(c.igUserId)) continue;
    try {
      const { conta, nova } = await gravarConta(c, conexao);
      (nova ? resumo.conectadas : resumo.atualizadas).push(conta.username);
      gravadas.push(conta);
    } catch (err) {
      resumo.ignoradas.push({ username: c.username || c.igUserId, motivo: err.message });
    }
  }

  await conexoes.atualizar(conexao.id, { ultimaBusca: new Date(), ultimoErro: '' }, conexao.usuarioId).catch(() => {});
  /* A busca automática roda a cada poucos minutos: só fala quando achou algo. */
  if (!soNovas || resumo.conectadas.length) {
    console.log(`✅ [Facebook] ${conexao.nome || 'conexão'}: ${resumo.conectadas.length} nova(s), ${resumo.atualizadas.length} atualizada(s), ${resumo.ignoradas.length} ignorada(s)`);
    broadcast('accounts', { action: 'facebook_import', ...resumoCurto(resumo), nomes: resumo.conectadas.slice(0, 3) }, conexao.usuarioId);
  }

  /* Avatar, métricas e série de seguidores sem esperar o próximo ciclo — uma
     de cada vez, para não abrir dezenas de chamadas à Meta de uma vez. */
  setImmediate(async () => {
    for (const conta of gravadas) {
      await require('./contas').sincronizar(conta).catch(() => {});
      await require('./insightSyncService').syncAccountInsights(conta).catch(() => {});
    }
  });
  return resumo;
}

function resumoCurto(r) {
  return { conectadas: r.conectadas.length, atualizadas: r.atualizadas.length, ignoradas: r.ignoradas.length };
}

/** "3 contas novas e 2 atualizadas" — o texto do aviso de volta ao painel. */
function resumoEmTexto(r) {
  const partes = [];
  if (r.conectadas.length) partes.push(`${r.conectadas.length} conta${r.conectadas.length > 1 ? 's' : ''} nova${r.conectadas.length > 1 ? 's' : ''}`);
  if (r.atualizadas.length) partes.push(`${r.atualizadas.length} atualizada${r.atualizadas.length > 1 ? 's' : ''}`);
  if (r.ignoradas.length) partes.push(`${r.ignoradas.length} ignorada${r.ignoradas.length > 1 ? 's' : ''}`);
  return partes.length ? partes.join(', ') : 'nenhuma conta do Instagram encontrada';
}

// ── Os três jeitos de chegar aqui ───────────────────────────────────────────

/** Retorno do Login do Facebook: código → token de 60 dias → todas as contas. */
async function conectarPorCodigo(code, stateLido) {
  const app = await credenciais(stateLido.metaAppId, stateLido.usuarioId);
  /* Com config_id (de um `fbLoginConfigId` cadastrado ou de uma URL de login
     colada), a autorização já passou pelo login unificado — a pessoa escolheu
     o portfólio de negócios e as contas do Instagram na própria tela, sem
     Página nenhuma. As contas saem por `/me/assigned_instagram_accounts`,
     não pelas Páginas do perfil. */
  const unificado = !!(app.configId || app.loginUrlTemplate);
  const curto = await graph.trocarCodigoDoFacebook(code, app, config.oauthRedirectUri);
  let token = curto;
  let expiraEm = new Date(Date.now() + 60 * 60 * 1000);
  try {
    ({ token, expiraEm } = await graph.tokenLongoDoFacebook(curto, app));
  } catch (err) {
    console.warn(`⚠️ [Facebook] token de 60 dias não saiu, guardando o curto: ${err.message}`);
  }
  const quem = await identificar(token, app, { unificado });
  const conexao = await conexoes.salvar({
    usuarioId: stateLido.usuarioId, metaAppId: app.id, tipo: 'login',
    fbId: quem.fbId, nome: quem.nome, token, expiraEm: quem.expiraEm === undefined ? expiraEm : quem.expiraEm,
  });
  const resumo = await importar(conexao, { unificado });
  if (quem.faltam.length) resumo.avisos.unshift(`Permissões que faltaram na autorização: ${quem.faltam.join(', ')}.`);
  return { ...resumo, conexao: conexoes.paraApi(conexao) };
}

/** Prepara um token colado (usuário do sistema do BM, ou de perfil). */
async function prepararToken(tokenColado, usuarioId, metaAppId = null) {
  const token = String(tokenColado || '').trim();
  if (!graph.ehTokenDoFacebook(token)) {
    throw new Error('Este não é um token do Facebook. O token do usuário do sistema do BM começa com "EAA".');
  }
  const app = await metaApps.credenciaisDoFacebook(metaAppId, usuarioId).catch(() => null);
  const appOk = app && !app.erro ? app : null;
  let quem = await identificar(token, appOk);
  let final = token;
  /* Token de perfil de curta duração (o do Explorador da Graph): vira o de 60 dias. */
  if (appOk && quem.tipo === 'login' && quem.expiraEm && quem.expiraEm - Date.now() < 2 * 24 * 60 * 60 * 1000) {
    const longo = await graph.tokenLongoDoFacebook(token, appOk).catch(() => null);
    if (longo?.token) { final = longo.token; quem = { ...quem, expiraEm: longo.expiraEm }; }
  }
  return { token: final, quem, app: appOk };
}

/** Prévia: as contas que o token alcança, sem gravar nada. */
async function previa(tokenColado, usuarioId, metaAppId = null) {
  const { token, quem } = await prepararToken(tokenColado, usuarioId, metaAppId);
  const achadas = await descobrir(token);
  const minhas = new Set((await accounts.de(usuarioId).findMany({}, { orderBy: 'created_at' })).map(a => a.igUserId));
  return {
    quem: { nome: quem.nome, tipo: quem.tipo || 'sistema', expiraEm: quem.expiraEm || null },
    contas: achadas.contas.map(c => ({ ...c, jaConectada: minhas.has(c.igUserId) })),
    semInstagram: achadas.semInstagram,
    avisos: [
      ...(quem.faltam.length ? [`O token não tem as permissões: ${quem.faltam.join(', ')}. Gere de novo marcando todas.`] : []),
      ...[await explicarSemInstagram(token, achadas, metaAppId, usuarioId).catch(() => null)].filter(Boolean),
      ...achadas.avisos,
    ],
  };
}

/** Token colado → conexão guardada → contas escolhidas (ou todas) conectadas. */
async function conectarPorToken(tokenColado, usuarioId, { metaAppId = null, igIds = null } = {}) {
  const { token, quem, app } = await prepararToken(tokenColado, usuarioId, metaAppId);
  const conexao = await conexoes.salvar({
    usuarioId, metaAppId: app?.id || null, tipo: quem.tipo || 'sistema',
    fbId: quem.fbId, nome: quem.nome, token, expiraEm: quem.expiraEm || null,
  });
  const resumo = await importar(conexao, { igIds });
  return { ...resumo, conexao: conexoes.paraApi(conexao) };
}

/** "Buscar contas novas": passa por todas as conexões guardadas do usuário. */
async function buscarNovas(usuarioId, conexaoId = null) {
  const lista = conexaoId
    ? [await conexoes.porId(conexaoId, usuarioId)].filter(Boolean)
    : await conexoes.doUsuario(usuarioId);
  if (!lista.length) throw new Error(conexaoId ? 'Conexão não encontrada' : 'Nenhuma conexão pelo Facebook/BM ainda.');
  const total = { conectadas: [], atualizadas: [], ignoradas: [], semInstagram: [], avisos: [] };
  for (const conexao of lista) {
    try {
      const r = await importar(conexao);
      for (const k of Object.keys(total)) total[k].push(...r[k]);
    } catch (err) {
      total.avisos.push(`${conexao.nome || 'Conexão'}: ${err.message}`);
    }
  }
  total.semInstagram = [...new Set(total.semInstagram)];
  return total;
}

// ── Busca automática ────────────────────────────────────────────────────────

/* Conta criada no Instagram e ligada ao Facebook aparece no painel sozinha:
   de tempos em tempos, cada conexão guardada é lida de novo e só as contas
   que ainda não estão no painel entram. Conexão vencida fica de fora até a
   pessoa entrar com o Facebook de novo (o painel já avisa pelas contas). */
const BUSCA_MIN = Math.max(5, Number(process.env.BUSCA_CONTAS_FB_MIN) || 15);
let _buscando = false;

async function buscarNovasDeTodos({ agora = Date.now() } = {}) {
  if (_buscando) return { conexoes: 0, novas: 0 };
  _buscando = true;
  let novas = 0, lidas = 0;
  try {
    for (const conexao of await conexoes.todasComToken()) {
      if (!conexao.token || (conexao.expiraEm && new Date(conexao.expiraEm).getTime() < agora)) continue;
      lidas += 1;
      try {
        novas += (await importar(conexao, { soNovas: true })).conectadas.length;
      } catch (err) {
        console.log(`⚠️ [Facebook] busca automática (${conexao.nome || conexao.id}): ${err.message}`);
      }
    }
  } finally { _buscando = false; }
  return { conexoes: lidas, novas };
}

function iniciarBuscaAutomatica() {
  const roda = () => buscarNovasDeTodos().catch(err => console.log(`⚠️ [Facebook] busca automática: ${err.message}`));
  setTimeout(roda, 3 * 60_000);
  setInterval(roda, BUSCA_MIN * 60_000);
}

module.exports = {
  ALVO, ESCOPOS, urlDeAutorizacao, conectarPorCodigo, previa, conectarPorToken, buscarNovas,
  descobrir, descobrirUnificado, importar, resumoEmTexto, buscarNovasDeTodos, iniciarBuscaAutomatica, BUSCA_MIN,
};
