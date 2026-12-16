'use strict';

/**
 * Conectar contas por senha (instagrapi) — rotas com login, todas atrás de
 * `auth` (montado em app.js).
 *
 *   POST   /instagrapi/login             usuário + senha (+ proxy opcional)
 *   POST   /instagrapi/codigo            o código do passo 2, quando pedido
 *   POST   /instagrapi/:accountId/testar  confere a sessão sem publicar nada
 *   DELETE /instagrapi/:accountId         desconecta (esquece a sessão local)
 */

const router = require('express').Router();
const conexaoSenha = require('../services/conexaoSenha');
const accounts = require('../repos/accounts');

router.post('/login', async (req, res) => {
  try {
    const r = await conexaoSenha.iniciarLogin({
      usuarioId: req.user.id,
      username: req.body?.username,
      password: req.body?.password,
      proxy: req.body?.proxy,
      accountId: req.body?.accountId || null,
    });
    res.json(r);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/codigo', async (req, res) => {
  try {
    const r = await conexaoSenha.confirmarCodigo({
      usuarioId: req.user.id,
      accountId: req.body?.accountId,
      code: req.body?.code,
    });
    res.json(r);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:accountId/testar', async (req, res) => {
  const conta = await accounts.de(req.user.id).findById(req.params.accountId);
  if (!conta || conta.provider !== 'instagrapi') return res.status(404).json({ error: 'Conta não encontrada' });
  const atualizada = await conexaoSenha.conferirSessao(conta);
  res.json({ success: atualizada.healthStatus === 'ativa', account: accounts.paraApi(atualizada) });
});

router.delete('/:accountId', async (req, res) => {
  const conta = await conexaoSenha.desconectar(req.user.id, req.params.accountId);
  if (!conta) return res.status(404).json({ error: 'Conta não encontrada' });
  res.json({ success: true });
});

module.exports = router;
