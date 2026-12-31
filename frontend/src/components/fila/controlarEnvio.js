import api from '../../services/api';

const ROTAS = { pausar: 'pause', retomar: 'resume', cancelar: 'cancel' };

/** Pausa, retoma ou cancela um envio; publicação sem envio (story, repostagem) sai da fila apagando o registro. */
export const controlarEnvio = (envio, acao) => (envio.jobId
  ? api.post(`/jobs/${envio.jobId}/${ROTAS[acao]}`)
  : api.delete(`/posts/${envio.id}`));

/** O texto da confirmação de cancelar, igual na Fila e no Dashboard. */
export const perguntaDeCancelar = envio => (envio.controle
  ? {
    title: 'Cancelar este envio?', confirmLabel: 'Cancelar envio', cancelLabel: 'Voltar',
    message: 'O que ainda não saiu não será publicado, e não dá para desfazer. O que já saiu continua no Instagram. Para só dar um tempo, use Pausar.',
  }
  : {
    title: 'Tirar da fila?', confirmLabel: 'Tirar da fila', cancelLabel: 'Voltar',
    message: 'O que ainda não saiu não será publicado. O que já saiu continua no Instagram.',
  });
