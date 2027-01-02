'use strict';

const router = require('express').Router();
const accounts = require('../repos/accounts');
const contas = require('../services/contas');
const cotaDaApi = require('../services/cotaDaApi');
const grupos = require('../services/gruposDeContas');
const { doDia } = require('../services/publicacoesDoDia');
const { broadcast } = require('../events/broadcaster');

router.get('/', async (req, res) => {
  const minhas = accounts.de(req.user.id);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));
  const [lista, total, meusGrupos, dia] = await Promise.all([
    minhas.findMany({}, { orderBy: 'created_at desc', limit, offset: (page - 1) * limit }),
    minhas.count(),
    grupos.listar(req.user.id),
    doDia(req.user.id),
  ]);
  res.json({
    accounts: lista.map(c => ({ ...accounts.paraApi(c), hoje: dia.get(String(c.id)) })),
    grupos: meusGrupos.map(({ id, nome, cor }) => ({ id, nome, cor })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

/* ── Grupos de contas ── */

/** Responde a ação e avisa as telas abertas; o que a pessoa pode corrigir volta com a mensagem. */
const acaoDeGrupo = acao => async (req, res) => {
  try {
    const resposta = await acao(req);
    broadcast('accounts', { action: 'grupos' }, req.user.id);
    res.json(resposta || { success: true });
  } catch (err) {
    if (!(err instanceof grupos.ErroDeGrupo)) throw err;
    res.status(err.status).json({ error: err.message });
  }
};
router.post('/grupos', acaoDeGrupo(req => grupos.salvar(req.user.id, null, req.body || {})));
router.put('/grupos/:id', acaoDeGrupo(req => grupos.salvar(req.user.id, req.params.id, req.body || {})));
router.delete('/grupos/:id', acaoDeGrupo(req => grupos.apagar(req.user.id, req.params.id)));
router.put('/grupo', acaoDeGrupo(async req => ({ movidas: await grupos.mover(req.user.id, req.body?.contas, req.body?.grupoId) })));

/** A cota da API (publicações em 24h) de cada conta conectada. */
router.get('/cota', async (req, res) => {
  const lista = (await accounts.de(req.user.id).findMany({})).filter(c => c.accessToken && c.igUserId);
  const resultado = await Promise.all(lista.map(async c => {
    const cota = await cotaDaApi.consultar(c);
    if (!cota) return { accountId: c.id, username: c.username, disponivel: false };
    return {
      accountId: c.id, username: c.username, disponivel: true,
      usage: cota.usage, limite: cota.limite, restante: Math.max(0, cota.limite - cota.usage),
      cheia: cota.cheia, libera: cota.cheia ? await cotaDaApi.proximaLiberacao(c) : null,
    };
  }));
  res.json({ limite: cotaDaApi.LIMITE, contas: resultado });
});

router.post('/sync-all', async (req, res) => {
  await contas.sincronizarTodas(req.user.id);
  res.json({ success: true });
});

router.post('/:id/sync', async (req, res) => {
  const conta = await accounts.de(req.user.id).findById(req.params.id);
  if (!conta) return res.status(404).json({ error: 'Conta não encontrada' });
  res.json(accounts.paraApi(await contas.sincronizar(conta)));
});

router.delete('/:id', async (req, res) => {
  if (!(await accounts.de(req.user.id).findById(req.params.id))) return res.status(404).json({ error: 'Conta não encontrada' });
  await contas.remover(req.params.id);
  broadcast('accounts', { action: 'deleted' }, req.user.id);
  res.json({ success: true });
});

module.exports = router;
