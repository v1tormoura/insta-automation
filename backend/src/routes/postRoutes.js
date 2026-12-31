const router = require('express').Router();
const upload = require('../config/upload');

const {
  createPost, getPosts, deletePost, cancelPost, retryPost, retryAllErrors, filaDePostagens, enviosDaFila, logs, limparFila,
  fimDaFila, listarIntervalos, salvarIntervalo, ativarIntervalo, apagarIntervalo,
} = require('../controllers/postController');

router.post('/arquivos-temporarios', upload.temporario.array('media'), (req, res) => {
  res.json({ files: req.files.map(({ filename }) => ({ filename })) });
});
router.post('/', upload.temporario.any(), createPost);
router.post('/retry-errors', retryAllErrors);

/* A fila fica ANTES de `/:id` — senão o Express casaria 'fila' como um id e a
   rota nunca seria alcançada. */
router.get('/fila', filaDePostagens);
router.get('/fila/envios', enviosDaFila);
router.get('/logs', logs);
// Configurações de envio (Nexora antigo): iniciar em sequência e intervalos salvos.
router.get('/fim-da-fila', fimDaFila);
router.get('/intervalos', listarIntervalos);
router.post('/intervalos', salvarIntervalo);
router.put('/intervalos/:id', salvarIntervalo);
router.patch('/intervalos/:id/ativo', ativarIntervalo);
router.delete('/intervalos/:id', apagarIntervalo);
router.post('/fila/limpar', limparFila);

router.get('/', getPosts);
router.delete('/:id', deletePost);
router.patch('/:id/cancel', cancelPost);
router.post('/:id/retry', retryPost);

module.exports = router;
