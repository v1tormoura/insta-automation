'use strict';

/**
 * Conexão das contas pela API oficial.
 *
 * Públicas (o navegador que autoriza pode não estar logado no painel):
 *   GET  /url               — URL de autorização: com login, ou com `dono`
 *                             assinado (link guiado)
 *   POST /connect/:state    — conclui com a URL de retorno (state assinado)
 *   GET  /callback          — retorno direto do Instagram, se configurado para cá
 * Com login:
 *   GET    /dono            — o `dono` assinado que vai no link guiado
 *   POST   /connect-by-token
 *   DELETE /disconnect/:accountId
 *
 * Pelo Facebook / Business Manager (conexaoFacebook.js), com login:
 *   GET    /facebook/url              — URL do Login do Facebook
 *   POST   /facebook/previa           — contas que um token colado alcança
 *   POST   /facebook/conectar         — token colado → contas conectadas
 *   GET    /facebook/conexoes         — as conexões guardadas
 *   POST   /facebook/buscar           — busca contas novas (todas ou ?conexao=)
 *   DELETE /facebook/conexoes/:id     — esquece a conexão (as contas ficam)
 * O retorno do Login do Facebook chega pelo mesmo /connect/:state e /callback,
 * com o `alvo` "facebook" no state.
 */

const router = require('express').Router();
const auth = require('../middleware/auth');
const config = require('../config');
const conexao = require('../services/conexao');
const conexaoFacebook = require('../services/conexaoFacebook');
const conexoesFacebook = require('../repos/conexoesFacebook');
const graph = require('../services/instagramAPI');
const accounts = require('../repos/accounts');

/**
 * O `redirect_uri` configurado é alcançável pelo navegador de quem autoriza?
 * `localhost` com o painel num domínio público é a máquina de quem clica, não
 * o servidor — o Instagram devolveria o código para lugar nenhum.
 * @returns {string|null}
 */
function avisoDoRedirect(redirect, frontend) {
  const bruto = String(redirect || '').trim();
  if (!bruto) return 'OAUTH_REDIRECT_URI não está configurado — o Instagram não tem para onde devolver a autorização.';
  let host;
  try { host = new URL(bruto).hostname.toLowerCase().replace(/^\[|\]$/g, ''); }
  catch { return `OAUTH_REDIRECT_URI não é uma URL válida: "${bruto.slice(0, 80)}".`; }
  const local = h => ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(h);
  if (!local(host)) return null;
  let frontHost = '';
  try { frontHost = new URL(String(frontend || '')).hostname.toLowerCase(); } catch { /* sem frontend */ }
  if (!frontHost || local(frontHost)) return null;
  return `OAUTH_REDIRECT_URI aponta para ${host}, que é a máquina de quem clica — não este servidor. `
    + `Troque para ${String(frontend).replace(/\/$/, '')}/oauth-callback no .env E cadastre o mesmo endereço no painel da Meta.`;
}

/** Com login, o dono é quem está logado; no link guiado, o `dono` assinado. */
async function donoDaUrl(req) {
  if (req.query.dono) return conexao.lerDono(String(req.query.dono));
  return (await auth.lerUsuario(req)).usuario?.id || null;
}

router.get('/dono', auth, (req, res) => {
  res.json({ dono: conexao.assinarDono(req.user.id) });
});

router.get('/url', async (req, res) => {
  const usuarioId = await donoDaUrl(req);
  if (!usuarioId) return res.status(401).json({ error: 'Link de conexão inválido — gere um novo no painel.' });
  const r = await conexao.urlDeAutorizacao({
    accountId: req.query.accountId || 'new',
    metaAppId: req.query.metaAppId || null,
    usuarioId,
    // ?login=0: usar a sessão do Instagram que já está aberta neste navegador.
    ...(req.query.login === '0' ? { forcarLogin: false } : {}),
  });
  if (!r) return res.status(400).json({ error: 'Nenhum App Meta cadastrado. Cadastre um app na página API Meta antes de conectar.' });
  const aviso = avisoDoRedirect(config.oauthRedirectUri, config.frontendUrl);
  res.json({ ...r, ...(aviso ? { aviso } : {}) });
});

router.post('/connect/:state', async (req, res) => {
  const state = conexao.lerState(req.params.state);
  if (!state) return res.status(403).json({ error: 'Autorização inválida ou adulterada. Tente conectar novamente.' });

  let code = null;
  try { code = new URL(String(req.body?.pastedUrl || '').trim()).searchParams.get('code'); }
  catch { return res.status(400).json({ error: 'URL inválida. Cole a URL completa da barra de endereços.' }); }
  if (!code) return res.status(400).json({ error: 'A URL não tem o código da autorização. Copie a URL inteira depois de autorizar.' });

  try {
    if (state.alvo === conexaoFacebook.ALVO) {
      const resumo = await conexaoFacebook.conectarPorCodigo(code, state);
      return res.json({ success: true, facebook: true, resumo, message: conexaoFacebook.resumoEmTexto(resumo) });
    }
    const conta = await conexao.conectarPorCodigo(code, state);
    res.json({ success: true, username: conta.username, message: `@${conta.username} conectada via OAuth.` });
  } catch (err) {
    console.error('❌ [OAuth]', err.message);
    res.status(400).json({ error: err.message });
  }
});

router.get('/callback', async (req, res) => {
  const erro = msg => res.redirect(`${config.frontendUrl}/accounts?oauth=error&msg=${encodeURIComponent(msg)}`);
  if (req.query.error) return erro(req.query.error_description || req.query.error);
  if (!req.query.code) return erro('codigo_nao_encontrado');
  const state = conexao.lerState(req.query.state);
  if (!state) return erro('Autorização inválida ou adulterada. Tente conectar novamente.');

  try {
    if (state.alvo === conexaoFacebook.ALVO) {
      const resumo = await conexaoFacebook.conectarPorCodigo(req.query.code, state);
      return res.redirect(`${config.frontendUrl}/accounts?oauth=facebook&msg=${encodeURIComponent(conexaoFacebook.resumoEmTexto(resumo))}`);
    }
    const conta = await conexao.conectarPorCodigo(req.query.code, state);
    res.redirect(`${config.frontendUrl}/conectar?ok=${encodeURIComponent(conta.username)}`);
  } catch (err) {
    console.error('❌ [OAuth] callback:', err.message);
    erro(err.message);
  }
});

router.post('/connect-by-token', auth, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'Token obrigatório' });
  try {
    /* Token do Facebook (EAA…) não é de UMA conta: traz todas as das Páginas. */
    if (graph.ehTokenDoFacebook(token)) {
      const resumo = await conexaoFacebook.conectarPorToken(token, req.user.id);
      return res.json({ success: true, facebook: true, resumo, message: conexaoFacebook.resumoEmTexto(resumo) });
    }
    const conta = await conexao.conectarPorToken(token, req.body?.accountId || 'new', req.user.id);
    res.json({ success: true, username: conta.username, message: `@${conta.username} conectada via token!` });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Token inválido ou sem permissão' });
  }
});

// ── Facebook / Business Manager ─────────────────────────────────────────────

/** Erro da Meta ou de configuração → 400 com a mensagem; o resto é 500. */
function responderErro(res, err, contexto) {
  console.error(`❌ [Facebook] ${contexto}:`, err.message);
  res.status(err.name === 'GraphError' || err.message ? 400 : 500).json({ error: err.message || 'Falha ao falar com a Meta' });
}

router.get('/facebook/url', auth, async (req, res) => {
  try {
    const r = await conexaoFacebook.urlDeAutorizacao({
      metaAppId: req.query.metaAppId || null, usuarioId: req.user.id,
      exigirUnificado: req.query.modo === 'unificado',
    });
    const aviso = avisoDoRedirect(config.oauthRedirectUri, config.frontendUrl);
    res.json({ ...r, redirectUri: config.oauthRedirectUri, ...(aviso ? { aviso } : {}) });
  } catch (err) { responderErro(res, err, 'url'); }
});

router.post('/facebook/previa', auth, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'Cole o token do usuário do sistema do BM' });
  try {
    res.json(await conexaoFacebook.previa(token, req.user.id, req.body?.metaAppId || null));
  } catch (err) { responderErro(res, err, 'prévia'); }
});

router.post('/facebook/conectar', auth, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'Cole o token do usuário do sistema do BM' });
  const igIds = Array.isArray(req.body?.igIds) ? req.body.igIds.map(String).slice(0, 500) : null;
  try {
    const resumo = await conexaoFacebook.conectarPorToken(token, req.user.id, { metaAppId: req.body?.metaAppId || null, igIds });
    res.json({ success: true, resumo, message: conexaoFacebook.resumoEmTexto(resumo) });
  } catch (err) { responderErro(res, err, 'conectar'); }
});

router.get('/facebook/conexoes', auth, async (req, res) => {
  res.json(await conexoesFacebook.listar(req.user.id));
});

router.post('/facebook/buscar', auth, async (req, res) => {
  try {
    const resumo = await conexaoFacebook.buscarNovas(req.user.id, req.query.conexao || req.body?.conexaoId || null);
    res.json({ success: true, resumo, message: conexaoFacebook.resumoEmTexto(resumo) });
  } catch (err) { responderErro(res, err, 'buscar'); }
});

router.delete('/facebook/conexoes/:id', auth, async (req, res) => {
  const removida = await conexoesFacebook.remover(req.params.id, req.user.id);
  if (!removida) return res.status(404).json({ error: 'Conexão não encontrada' });
  res.json({ success: true });
});

router.delete('/disconnect/:accountId', auth, async (req, res) => {
  const conta = await accounts.de(req.user.id).update(req.params.accountId, {
    accessToken: '', tokenExpiresAt: null, healthStatus: 'token_invalido', lastError: 'Desconectada no painel — reconecte para voltar a publicar',
  });
  if (!conta) return res.status(404).json({ error: 'Conta não encontrada' });
  res.json({ success: true });
});

module.exports = router;
module.exports.avisoDoRedirect = avisoDoRedirect;
