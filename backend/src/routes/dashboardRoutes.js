const router = require('express').Router();

const { getDashboard, getAccountStats, getLivePosts } = require('../controllers/dashboardController');
const { getNexora, getVendas, getRankingUsuarios, getMetricasGlobais } = require('../controllers/nexoraController');

router.get('/', getDashboard);
router.get('/account-stats', getAccountStats);
router.get('/live-posts', getLivePosts);
// Dashboard no formato do Nexora antigo (ver nexoraController).
router.get('/nexora', getNexora);
router.get('/vendas', getVendas);
router.get('/ranking-usuarios', getRankingUsuarios);
router.get('/metricas-globais', getMetricasGlobais);

/* Diagnóstico dos números do Instagram, conta por conta e na hora (ver diagnosticoInsights). */
router.get('/diagnostico-insights', async (req, res) => {
  try {
    res.json(await require('../services/diagnosticoInsights').gerar(req.user.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* Teste real: a Meta consegue baixar uma foto deste servidor, pelo domínio e pelo IP? (nada é publicado) */
router.post('/diagnostico-insights/teste-meta', async (req, res) => {
  try {
    res.json(await require('../services/diagnosticoInsights').testeDaMeta(req.user.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* Mapa do Dashboard: audiência por estado (demografia oficial da Meta). */
router.get('/audiencia-estados', async (req, res) => {
  try {
    const { accounts } = require('../repos');
    const contas = await accounts.de(req.user.id).findMany();
    res.json(await require('../services/audienciaPorEstado').doUsuario(contas, String(req.query.metrica || 'alcancados')));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
