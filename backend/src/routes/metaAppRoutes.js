'use strict';

const router = require('express').Router();
const metaApps = require('../repos/metaApps');
const config = require('../config');
const donoDoCadastro = req => req.user.papel === 'admin' ? null : req.user.id;

const aparado = v => String(v ?? '').trim();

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

/* O cadastro é o do app do Instagram (Meta Developers → Instagram →
   "Configuração da API com login do Instagram"): o ID e a chave secreta de
   lá são os que o login e a troca de token usam. As colunas antigas da Meta
   (`app_id`/`app_secret`, obrigatórias no banco) recebem os mesmos valores
   quando não vierem — quem cadastrava só elas continua funcionando. */
router.post('/', async (req, res) => {
  const { name, appId, appSecret, loginConfigId, instagramAppId, instagramAppSecret } = req.body || {};
  const igId = aparado(instagramAppId) || aparado(appId);
  const igSegredo = aparado(instagramAppSecret) || aparado(appSecret);
  if (!aparado(name)) return res.status(400).json({ error: 'Nome obrigatório' });
  if (!igId) return res.status(400).json({ error: 'ID do app do Instagram obrigatório' });
  if (!igSegredo) return res.status(400).json({ error: 'Chave secreta do app do Instagram obrigatória' });
  const app = await metaApps.criar({
    name: aparado(name),
    instagramAppId: igId, instagramAppSecret: igSegredo,
    appId: aparado(appId) || igId, appSecret: aparado(appSecret) || igSegredo,
    loginConfigId: aparado(loginConfigId),
  }, donoDoCadastro(req));
  res.status(201).json(app);
});

router.patch('/:id', async (req, res) => {
  const campos = {};
  for (const k of ['name', 'appId', 'appSecret', 'loginConfigId', 'instagramAppId', 'instagramAppSecret']) {
    if (req.body?.[k] !== undefined) campos[k] = aparado(req.body[k]);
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
