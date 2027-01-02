/**
 * O que ainda falta, o que impede e o que merece atenção num envio, antes de
 * publicar. O servidor confere tudo de novo; aqui é para a pessoa saber antes
 * de esperar o upload.
 */
import { plural } from '../utils/fila';

/* Duração aceita pelo Instagram: espelha backend/src/services/conferirMidias.js. */
const DURACAO = { reel: [3, 15 * 60, 'O Reel'], story: [3, 60, 'O Story'] };
const FOLGA_S = 0.1;
const LIMITE_DA_LEGENDA = 2200;
export const LIMITE_DE_HASHTAGS = 5;

const segundos = s => `${s.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
const tempo = s => (s >= 120 ? `${Math.round(s / 60)} min` : segundos(s));

/** O motivo de o Instagram recusar um vídeo desta duração, ou null. */
export function problemaDeDuracao(duracao, postType) {
  if (!duracao) return null;
  const [minimo, maximo, quem] = DURACAO[postType === 'story' ? 'story' : 'reel'];
  if (duracao < minimo - FOLGA_S) return `Vídeo de ${segundos(duracao)}. ${quem} precisa de pelo menos ${segundos(minimo)}.`;
  if (duracao > maximo + FOLGA_S) return `Vídeo de ${tempo(duracao)}. ${quem} aceita até ${tempo(maximo)}.`;
  return null;
}

export const contarHashtags = texto => (String(texto || '').match(/#[\p{L}\p{N}_]+/gu) || []).length;

const SEM_CONDICAO = {
  token_invalido: 'precisa reconectar', banida: 'está bloqueada no Instagram', conta_pessoal: 'é conta pessoal e não publica pela API',
};

/**
 * @param {object} p
 * @param {{key: string}[]} p.itens
 * @param {Record<string, string>} p.motivos       chave da mídia → por que ela seria recusada
 * @param {object[]} p.contas                      as escolhidas
 * @param {string} p.postType
 * @param {string} p.legenda                       o texto que sai (com o final fixo)
 * @param {{ativa: boolean, quantas: number}} p.sorteio
 * @param {string} p.inicioModo
 * @param {string} p.agendadoEm
 * @param {{semConta: number, picoPorContaEm24h: number}} p.resumo
 * @param {number} p.limiteDaCota
 * @returns {{onde: 'midia'|'legenda'|'contas'|'envio', nivel: 'falta'|'erro'|'aviso', texto: string}[]}
 */
export function conferirEnvio({ itens, motivos = {}, contas, postType, legenda, sorteio, inicioModo, agendadoEm, resumo, limiteDaCota, agora = Date.now() }) {
  const achados = [];
  const achar = (onde, nivel, texto) => achados.push({ onde, nivel, texto });

  if (!itens.length) achar('midia', 'falta', 'Escolha a mídia');
  const ruins = itens.map((it, i) => [i + 1, motivos[it.key]]).filter(([, m]) => m);
  for (const [n, motivo] of ruins.slice(0, 3)) achar('midia', 'erro', `Mídia ${n}: ${motivo}`);
  if (ruins.length > 3) achar('midia', 'erro', `E mais ${ruins.length - 3} com problema, marcadas em vermelho.`);

  if (postType !== 'story') {
    const texto = String(legenda || '').trim();
    if (sorteio.ativa ? !sorteio.quantas && !texto : !texto) achar('legenda', 'aviso', 'Vai sair sem legenda.');
    // Com variáveis o tamanho muda em cada conta: quem mede é o servidor.
    if (!sorteio.ativa && !texto.includes('{') && texto.length > LIMITE_DA_LEGENDA) achar('legenda', 'erro', `A legenda passou de ${LIMITE_DA_LEGENDA.toLocaleString('pt-BR')} caracteres.`);
    const hashtags = contarHashtags(legenda);
    if (!sorteio.ativa && hashtags > LIMITE_DE_HASHTAGS) {
      achar('legenda', 'aviso', `${hashtags} hashtags: o Instagram aceita ${LIMITE_DE_HASHTAGS}, as outras saem antes de publicar.`);
    }
  }

  if (!contas.length) achar('contas', 'falta', 'Escolha as contas');
  for (const [estado, frase] of Object.entries(SEM_CONDICAO)) {
    const quais = contas.filter(c => c.healthStatus === estado);
    if (quais.length) achar('contas', 'aviso', quais.length === 1 ? `@${quais[0].username} ${frase}.` : `${quais.length} contas escolhidas: cada uma ${frase}.`);
  }

  if (inicioModo === 'escolher') {
    if (!agendadoEm) achar('envio', 'falta', 'Escolha a data e a hora');
    else if (new Date(agendadoEm).getTime() < agora - 60_000) achar('envio', 'erro', 'O horário escolhido já passou.');
  }
  if (itens.length && contas.length) {
    if (resumo.semConta) achar('envio', 'aviso', `${plural(resumo.semConta, 'mídia ficou', 'mídias ficaram')} sem conta e não ${resumo.semConta === 1 ? 'sai' : 'saem'}.`);
    if (limiteDaCota && resumo.picoPorContaEm24h > limiteDaCota) {
      achar('envio', 'aviso', `Até ${resumo.picoPorContaEm24h} posts por conta em 24 h. O Instagram aceita ${limiteDaCota}: o resto espera a cota liberar.`);
    }
  }
  return achados;
}

/** O que não deixa publicar: falta escolher algo ou o servidor recusaria. */
export const impede = achado => achado.nivel !== 'aviso';
