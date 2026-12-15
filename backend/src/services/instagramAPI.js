'use strict';

/**
 * Cliente da API oficial do Instagram — os dois caminhos que a Meta oferece:
 *
 *   Instagram Login  token "IG…"  → graph.instagram.com  (uma conta por token)
 *   Facebook Login   token "EAA…" → graph.facebook.com   (o perfil do Facebook
 *                    ou o usuário do sistema do BM; vale para todas as contas
 *                    do Instagram ligadas às Páginas dele — conexaoFacebook.js)
 *
 * Quem chama não escolhe o endereço: `get`/`post` olham o token. Os caminhos
 * de publicação, insights, stories e comentários são os mesmos nos dois.
 *
 * Só o que a Meta documenta para contas profissionais:
 *   OAuth .......... api.instagram.com/oauth/access_token (código → token curto)
 *   Token longo .... graph.instagram.com/access_token      (ig_exchange_token, 60 dias)
 *   Renovação ...... graph.instagram.com/refresh_access_token (ig_refresh_token)
 *   Perfil ......... GET  /me
 *   Publicação ..... em publicacao.js (vídeo enviado direto à Meta; foto pela URL)
 *   Comentário ..... POST /{media-id}/comments
 *   Cota ........... GET  /{ig-user-id}/content_publishing_limit
 *
 * O que ela NÃO faz (e por isso não existe aqui): login por senha, curtir,
 * seguir, editar perfil, figurinha de link/enquete em story, localização por
 * busca de lugar.
 */

/* A mesma versão do Nexora antigo (publicador-saas: META_GRAPH_VERSION v25.0).
   A métrica `views` — o número que o app do Instagram mostra — e o fim das
   métricas antigas (impressions, plays) vieram em versões depois da v21. */
const VERSAO = process.env.GRAPH_API_VERSION || 'v25.0';
const GRAPH = `https://graph.instagram.com/${VERSAO}`;
const GRAPH_FB = `https://graph.facebook.com/${VERSAO}`;
const TIMEOUT_MS = 30_000;

/** Token do Login do Facebook (perfil, Página ou usuário do sistema do BM). */
function ehTokenDoFacebook(token) {
  return /^EAA/.test(String(token || ''));
}

/** O endereço da Graph que entende este token. */
function baseDoToken(token) {
  return ehTokenDoFacebook(token) ? GRAPH_FB : GRAPH;
}


/** Erro da Graph com o código da Meta preservado (quem classifica precisa dele). */
class GraphError extends Error {
  constructor(erro, status) {
    super(erro?.error_user_msg || erro?.error_user_title || erro?.message || `Graph API respondeu ${status}`);
    this.name = 'GraphError';
    this.code = erro?.code;
    this.subcode = erro?.error_subcode;
    this.type = erro?.type;
    this.status = status;
    /* A mensagem técnica (sempre em inglês). A de cima vem no idioma da conta
       (francês, espanhol…) e não casa com a tradução para o português. */
    this.tecnica = erro?.message || '';
  }
}

async function lerResposta(res) {
  const texto = await res.text();
  let dados;
  try { dados = JSON.parse(texto); } catch { dados = { error: { message: texto.slice(0, 300) || `HTTP ${res.status}` } }; }
  if (dados?.error) throw new GraphError(dados.error, res.status);
  if (!res.ok) throw new GraphError({ message: `HTTP ${res.status}` }, res.status);
  return dados;
}

async function get(caminho, params, token) {
  const url = new URL(caminho.startsWith('http') ? caminho : baseDoToken(token) + caminho);
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  if (token) url.searchParams.set('access_token', token);
  return lerResposta(await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }));
}

async function post(caminho, params, token, diagnostico) {
  const corpo = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') corpo.set(k, String(v));
  if (token) corpo.set('access_token', token);
  const url = caminho.startsWith('http') ? caminho : baseDoToken(token) + caminho;
  const resposta = await fetch(url, { method: 'POST', body: corpo, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (diagnostico) {
    const id = resposta.headers?.get('x-fb-request-id');
    if (id && /^[\w-]{1,128}$/.test(id)) diagnostico.requestId = id;
  }
  return lerResposta(resposta);
}

/**
 * Envia o arquivo de vídeo DIRETO para a Meta (upload "resumable" da API
 * oficial), no container criado com `upload_type=resumable`. Assim a Meta não
 * precisa baixar o vídeo deste servidor — o que falha quando o domínio não é
 * alcançável por ela (IPv6 quebrado, firewall, servidor lento).
 */
async function enviarVideo(containerId, arquivo, token) {
  const fs = require('fs');
  const tamanho = fs.statSync(arquivo).size;
  const res = await fetch(`https://rupload.facebook.com/ig-api-upload/${VERSAO}/${containerId}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(tamanho) },
    body: fs.createReadStream(arquivo),
    duplex: 'half',
    signal: AbortSignal.timeout(15 * 60_000),
  });
  const texto = await res.text();
  let dados;
  try { dados = JSON.parse(texto); } catch { dados = {}; }
  if (!res.ok || dados?.error || dados?.debug_info || dados?.success === false) {
    const msg = dados?.debug_info?.message || dados?.error?.message || texto.slice(0, 200) || `HTTP ${res.status}`;
    throw new GraphError({ message: `Upload do vídeo para a Meta falhou: ${msg}`, code: dados?.error?.code }, res.status);
  }
  return dados;
}

/** POST com corpo JSON e o token no cabeçalho — o formato dos exemplos da Meta (upload resumable). */
async function postJson(caminho, corpo, token) {
  const limpo = Object.fromEntries(Object.entries(corpo || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const url = caminho.startsWith('http') ? caminho : baseDoToken(token) + caminho;
  return lerResposta(await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(limpo),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }));
}

// ── Tokens ───────────────────────────────────────────────────────────────────

/** Código do OAuth → token curto (1h) e o id da conta profissional. */
async function trocarCodigo(code, { appId, appSecret }, redirectUri) {
  const dados = await post('https://api.instagram.com/oauth/access_token', {
    client_id: appId,
    client_secret: appSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
  });
  // A resposta vem em `data[0]` em algumas versões e solta em outras.
  const r = Array.isArray(dados?.data) ? dados.data[0] : dados;
  if (!r?.access_token) throw new Error('A Meta não devolveu token na troca do código');
  return { token: r.access_token, userId: r.user_id ? String(r.user_id) : '' };
}

/** Token curto → longo (60 dias). */
async function tokenDeLongaDuracao(tokenCurto, appSecret) {
  const d = await get('https://graph.instagram.com/access_token', {
    grant_type: 'ig_exchange_token',
    client_secret: appSecret,
  }, tokenCurto);
  return { token: d.access_token, expiraEm: new Date(Date.now() + (d.expires_in || 5_184_000) * 1000) };
}

/** Renova um token longo ainda válido por mais 60 dias. */
async function renovarToken(tokenLongo) {
  const d = await get('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token' }, tokenLongo);
  return { token: d.access_token, expiraEm: new Date(Date.now() + (d.expires_in || 5_184_000) * 1000) };
}

// ── Perfil ───────────────────────────────────────────────────────────────────

/* Os campos que a conta profissional expõe com Instagram Login. Um campo que a
   API não conhece derruba a chamada inteira — por isso só estes. `user_id` é o
   id da conta profissional (o que publica); a partir da v23 o `id` passa a
   ser o id do usuário no app, então `user_id` vem primeiro. */
const CAMPOS_PERFIL = 'id,user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count';

/* Pelo Facebook a conta é lida pelo próprio id (o `/me` seria o perfil do
   Facebook). `account_type` e `user_id` não existem nesse caminho — só conta
   profissional chega por ele. */
const CAMPOS_PERFIL_FB = 'id,username,name,profile_picture_url,followers_count,follows_count,media_count';

/**
 * O perfil da conta, já no formato das colunas de `accounts`.
 * @param {string} token
 * @param {string} [igUserId] obrigatório com token do Facebook
 */
async function perfil(token, igUserId) {
  if (ehTokenDoFacebook(token)) {
    if (!igUserId) throw new Error('Conta do Facebook sem o id da conta do Instagram');
    const c = await get(`/${igUserId}`, { fields: CAMPOS_PERFIL_FB }, token);
    return {
      igUserId: String(c.id || igUserId),
      username: c.username || '',
      name: c.name || c.username || '',
      accountType: '',
      avatarUrl: c.profile_picture_url || '',
      followers: c.followers_count ?? null,
      following: c.follows_count ?? null,
      postsCount: c.media_count ?? null,
    };
  }
  const me = await get('/me', { fields: CAMPOS_PERFIL }, token);
  return {
    igUserId: String(me.user_id || me.id || ''),
    username: me.username || '',
    name: me.name || me.username || '',
    accountType: String(me.account_type || '').toLowerCase(),
    avatarUrl: me.profile_picture_url || '',
    followers: me.followers_count ?? null,
    following: me.follows_count ?? null,
    postsCount: me.media_count ?? null,
  };
}

function exigirConexao(conta) {
  if (!conta?.igUserId || !conta?.accessToken) {
    throw Object.assign(new Error(`@${conta?.username || '?'} não está conectada pela API oficial — reconecte em Contas`), { code: 'SEM_TOKEN' });
  }
}

// ── Comentário e cota ───────────────────────────────────────────────────────
// (A publicação em si mora em publicacao.js.)

/** Comenta numa mídia específica — a que a própria publicação devolveu. */
async function comentar(conta, mediaId, texto) {
  exigirConexao(conta);
  const d = await post(`/${mediaId}/comments`, { message: texto }, conta.accessToken);
  return d?.id ? String(d.id) : '';
}

/** Uso da cota de publicação nas últimas 24h. */
async function limiteDePublicacao(conta) {
  exigirConexao(conta);
  const d = await get(`/${conta.igUserId}/content_publishing_limit`, { fields: 'quota_usage,config' }, conta.accessToken);
  return Array.isArray(d?.data) ? d.data[0] || {} : d || {};
}

// ── Login do Facebook ───────────────────────────────────────────────────────

/** Código do Login do Facebook → token de usuário (curto). */
async function trocarCodigoDoFacebook(code, { appId, appSecret }, redirectUri) {
  const d = await get(`${GRAPH_FB}/oauth/access_token`, {
    client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code,
  }, null);
  if (!d?.access_token) throw new Error('A Meta não devolveu token na troca do código do Facebook');
  return d.access_token;
}

/** Token de usuário do Facebook → longo (≈60 dias). Token que não vence (usuário do sistema) volta igual. */
async function tokenLongoDoFacebook(token, { appId, appSecret }) {
  const d = await get(`${GRAPH_FB}/oauth/access_token`, {
    grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: token,
  }, null);
  const segundos = Number(d?.expires_in) || 0;
  return { token: d?.access_token || token, expiraEm: segundos ? new Date(Date.now() + segundos * 1000) : null };
}

/**
 * O que a Meta sabe do token: tipo (USER, SYSTEM_USER, PAGE), validade e
 * permissões. Precisa das credenciais do app; sem elas, ou se a Meta recusar,
 * devolve null — quem chama segue sem esses detalhes.
 */
async function depurarToken(token, app) {
  if (!app?.appId || !app?.appSecret) return null;
  try {
    const d = await get(`${GRAPH_FB}/debug_token`, { input_token: token }, `${app.appId}|${app.appSecret}`);
    const info = d?.data || {};
    const vence = Number(info.expires_at) || 0;
    return {
      valido: info.is_valid !== false,
      tipo: String(info.type || '').toUpperCase(),
      expiraEm: vence ? new Date(vence * 1000) : null,
      escopos: Array.isArray(info.scopes) ? info.scopes : [],
      /* Login do Facebook para Empresas libera permissão POR ativo: aqui
         vem, para cada permissão, em quais Páginas/contas ela vale. */
      granulares: Array.isArray(info.granular_scopes)
        ? info.granular_scopes.map(g => ({ escopo: String(g.scope || ''), alvos: (g.target_ids || []).map(String) }))
        : [],
      appId: info.app_id ? String(info.app_id) : '',
    };
  } catch { return null; }
}

module.exports = {
  GRAPH, GRAPH_FB, VERSAO, GraphError, get, post, postJson, enviarVideo,
  ehTokenDoFacebook, baseDoToken, trocarCodigoDoFacebook, tokenLongoDoFacebook, depurarToken,
  trocarCodigo, tokenDeLongaDuracao, renovarToken, perfil,
  comentar, limiteDePublicacao,
};
