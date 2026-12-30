import api from './api';
import { getToken } from './auth';

/**
 * Cliente da Variações de Mídia (backend/src/routes/preparosRoutes.js).
 * Um arquivo por chamada — o próprio backend só aceita um por requisição,
 * então quem envia vários chama `enviarArquivo` em sequência.
 */

export const configDoMotor = () => api.get('/preparos/config').then(r => r.data);

export const listar = (pagina = 1, porPagina = 20) =>
  api.get('/preparos', { params: { pagina, porPagina } }).then(r => r.data);

export const historico = () => api.get('/preparos/historico').then(r => r.data);

export function enviarArquivo(arquivo, { lote, config }) {
  const form = new FormData();
  form.append('arquivo', arquivo);
  if (lote) form.append('lote', lote);
  form.append('config', JSON.stringify(config));
  return api.post('/preparos/arquivos', form).then(r => r.data.item);
}

// <img>/<a> não mandam o cabeçalho Authorization — o token vai por query
// (o middleware de auth aceita os dois).
export const urlDaSaida = (id, { inline = false } = {}) =>
  `${api.defaults.baseURL}/preparos/saidas/${id}?token=${encodeURIComponent(getToken() || '')}${inline ? '&inline=1' : ''}`;
export const urlDaMiniatura = id =>
  `${api.defaults.baseURL}/preparos/saidas/${id}/miniatura?token=${encodeURIComponent(getToken() || '')}`;

export const pedirZip = saidas => api.post('/preparos/zip', { saidas }).then(r => r.data);
export const enviarParaBiblioteca = (saidas, pasta) => api.post('/preparos/biblioteca', { saidas, pasta }).then(r => r.data);
export const cancelar = ids => api.post('/preparos/cancelar', { ids }).then(r => r.data);
export const excluir = ids => api.delete('/preparos', { data: { ids } }).then(r => r.data);
