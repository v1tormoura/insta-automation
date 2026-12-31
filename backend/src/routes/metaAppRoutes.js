'use strict';

const router = require('express').Router();
const metaApps = require('../repos/metaApps');
const config = require('../config');
const donoDoCadastro = req => req.user.papel === 'admin' ? null : req.user.id;

const aparado = v => String(v ?? '').trim();

/* A "URL de login" que a Meta mostra em Login do Facebook para Empresas →
   Configurações. Guardada como modelo: na hora de conectar, só trocamos
   redirect_uri e state por de verdade — o resto (caminho com/sem versão,
   display, prompt, config_id…) sai exatamente como a Meta gerou, sem o
   sistema tentar adivinhar algum detalhe e divergir (foi o que causou
   "Invalid platform app" com a versão da API no caminho). */
const ERRO_URL_DE_LOGIN = 'URL de login inválida — cole a URL inteira, começando com https://';

/** @returns {{ok: true, valor: string}|{ok: false}} */
function urlDeLoginValida(v) {
  const texto = aparado(v);
  if (!texto) return { ok: true, valor: '' };
  try {
    const u = new URL(texto);
    if (u.protocol !== 'https:') throw new Error();
    return { ok: true, valor: texto };
  } catch {
    return { ok: false };
  }
}

/** Mensagem de erro quando um Config ID não é número (em geral, a chave secreta no campo errado). */
function erroNoConfigId({ loginConfigId, fbLoginConfigId }) {
  const campo = [
    ['Config ID do Instagram Login clássico', loginConfigId],
    ['Config ID do Login Unificado', fbLoginConfigId],
  ].find(([, valor]) => aparado(valor) && !/^\d+$/.test(aparado(valor)));
  return campo
    ? `O ${campo[0]} só tem números. O valor colado parece uma chave secreta: apague esse campo e use o da chave secreta.`
    : null;
}

router.get('/', async (req, res) => {
  if (req.query?.gerenciar === '1') return res.json(await metaApps.listar(donoDoCadastro(req)));
  const lista = await metaApps.listar(req.user.id, { incluirCompartilhados: true });
  const padrao = lista.find(app => app.isDefault);
  res.json(lista.map(app => ({
    id: app.id,
    name: app.name,
    appId: app.clientIdDoLogin,
    clientIdDoLogin: app.clientIdDoLogin,
    isDefault: app.id === padrao?.id,
    /* Conectar pelo Facebook/BM usa o app da Meta: a janela mostra quais
       apps servem para isso e com qual ID o login vai sair. */
    temAppDoFacebook: !!app.temAppDoFacebook,
    fbAppId: app.temAppDoFacebook ? app.appId : '',
  })));
});

/* O endereço de retorno que o servidor MANDA para a Meta. A tela mostrava um
   endereço deduzido no navegador — se o do servidor for outro, cadastrar o da
   tela dá "Invalid redirect_uri" com tudo parecendo certo. */
router.get('/config', (req, res) => {
  let dominio = '';
  try { dominio = new URL(config.oauthRedirectUri).hostname; } catch { /* URI mal formada: a tela mostra só ela */ }
  res.json({
    redirectUri: config.oauthRedirectUri,
    redirectAlternativa: `${config.publicUrl}/oauth/callback`,
    desautorizacao: `${config.publicUrl}/meta/deauthorize`,
    exclusaoDeDados: `${config.publicUrl}/meta/data-deletion`,
    siteUrl: config.frontendUrl,
    dominio,
  });
});

/* Aceita o par da Meta, o par do Instagram ou ambos. Cada chave fica com seu ID. */
router.post('/', async (req, res) => {
  const { name, appId, appSecret, loginConfigId, fbLoginConfigId, instagramAppId, instagramAppSecret, loginUrlTemplate } = req.body || {};
  const metaId = aparado(appId);
  const metaSegredo = aparado(appSecret);
  const igId = aparado(instagramAppId);
  const igSegredo = aparado(instagramAppSecret);
  if (!aparado(name)) return res.status(400).json({ error: 'Nome obrigatório' });
  if (!igId && (igSegredo || !metaId)) return res.status(400).json({ error: 'ID do app do Instagram obrigatório' });
  if (igId && !igSegredo) return res.status(400).json({ error: 'Chave secreta do app do Instagram obrigatória' });
  if (metaId && !metaSegredo) return res.status(400).json({ error: 'Meta App Secret obrigatório' });
  if (metaSegredo && !metaId) return res.status(400).json({ error: 'Meta App ID obrigatório' });
  const erroDoConfigId = erroNoConfigId(req.body);
  if (erroDoConfigId) return res.status(400).json({ error: erroDoConfigId });
  const urlLogin = urlDeLoginValida(loginUrlTemplate);
  if (!urlLogin.ok) return res.status(400).json({ error: ERRO_URL_DE_LOGIN });
  const app = await metaApps.criar({
    name: aparado(name),
    instagramAppId: igId, instagramAppSecret: igSegredo,
    appId: metaId || igId, appSecret: metaSegredo || igSegredo,
    loginConfigId: aparado(loginConfigId),
    fbLoginConfigId: aparado(fbLoginConfigId),
    loginUrlTemplate: urlLogin.valor,
  }, donoDoCadastro(req));
  res.status(201).json(app);
});

router.patch('/:id', async (req, res) => {
  const erroDoConfigId = erroNoConfigId(req.body || {});
  if (erroDoConfigId) return res.status(400).json({ error: erroDoConfigId });
  const campos = {};
  for (const k of ['name', 'appId', 'appSecret', 'loginConfigId', 'fbLoginConfigId', 'instagramAppId', 'instagramAppSecret']) {
    if (req.body?.[k] !== undefined) campos[k] = aparado(req.body[k]);
  }
  if (req.body?.loginUrlTemplate !== undefined) {
    const urlLogin = urlDeLoginValida(req.body.loginUrlTemplate);
    if (!urlLogin.ok) return res.status(400).json({ error: ERRO_URL_DE_LOGIN });
    campos.loginUrlTemplate = urlLogin.valor;
  }
  // Trocar o app do Instagram sem mandar os da Meta: as colunas antigas acompanham.
  if (campos.instagramAppId && campos.appId === undefined) campos.appId = campos.instagramAppId;
  if (campos.instagramAppSecret && campos.appSecret === undefined) campos.appSecret = campos.instagramAppSecret;
  const app = await metaApps.atualizar(req.params.id, campos, donoDoCadastro(req));
  if (!app) return res.status(404).json({ error: 'App não encontrado' });
  res.json(app);
});

router.post('/:id/set-default', async (req, res) => {
  if (!(await metaApps.definirPadrao(req.params.id, donoDoCadastro(req)))) return res.status(404).json({ error: 'App não encontrado' });
  res.json({ success: true });
});

router.delete('/:id', async (req, res) => {
  if (!(await metaApps.remover(req.params.id, donoDoCadastro(req)))) return res.status(404).json({ error: 'App não encontrado' });
  res.json({ success: true });
});

module.exports = router;
