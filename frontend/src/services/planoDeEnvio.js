/**
 * O plano de um envio, do jeito que o servidor vai executar — a mesma conta
 * de backend/src/services/distribuicao.js, para o resumo da tela Postar
 * mostrar exatamente o que vira fila (como o PlanSummary do Nexora antigo).
 */

export const DISTRIBUICOES = [
  { id: 'todas', rotulo: 'Todas recebem todos', dica: 'Cada mídia sai em todas as contas escolhidas.' },
  { id: 'rodizio', rotulo: 'Rodízio', dica: 'Uma mídia para cada conta, em ordem: 1ª conta, 2ª, 3ª… e volta.' },
  { id: 'blocos', rotulo: 'Em blocos', dica: 'Divide em partes seguidas: as primeiras mídias na 1ª conta, as seguintes na 2ª…' },
  { id: 'dividir', rotulo: 'Dividir (teste)', dica: 'Cada conta recebe uma mídia só, e as contas se dividem por igual entre as mídias (A, B, C…): dá para comparar qual rende mais.' },
  { id: 'deslocado', rotulo: 'Fila deslocada', dica: 'Todas publicam todas as mídias, mas cada conta começa num ponto diferente da fila — nunca duas com o mesmo vídeo ao mesmo tempo.' },
  { id: 'personalizada', rotulo: 'Personalizada', dica: 'Você escolhe as contas de cada mídia (comece de uma das outras e ajuste).' },
];

/** As contas de cada mídia (na ordem das mídias). */
export function distribuir(qtd, contas, modo) {
  const n = contas.length;
  if (!n) return Array.from({ length: qtd }, () => []);
  return Array.from({ length: qtd }, (_, i) => {
    if (modo === 'rodizio') return [contas[i % n]];
    if (modo === 'dividir') return contas.filter((_, j) => j % qtd === i);
    if (modo === 'blocos') return [contas[Math.min(n - 1, Math.floor((i * n) / qtd))]];
    return [...contas];
  });
}

/**
 * As contas de cada mídia, resolvidas para a tela.
 * @param {{key: string}[]} itens  as mídias, na ordem da tela
 * @param {string[]} contas
 * @param {string} modo
 * @param {Record<string, string[]>} personalizadas  (modo personalizada) contas por chave da mídia
 */
export function contasDeCadaMidia(itens, contas, modo, personalizadas = {}) {
  if (modo === 'personalizada') {
    return itens.map(it => {
      const lista = personalizadas[it.key];
      if (!Array.isArray(lista)) return [...contas];
      const escolhidas = new Set(lista.map(String));
      return contas.filter(id => escolhidas.has(String(id)));
    });
  }
  return distribuir(itens.length, contas, modo === 'deslocado' ? 'todas' : modo);
}

/** Ponto de partida da personalizada: o mapa de uma das automáticas. */
export function semearPersonalizada(itens, contas, modo) {
  const lista = distribuir(itens.length, contas, modo);
  return Object.fromEntries(itens.map((it, i) => [it.key, lista[i]]));
}

/** Quantas mídias cada conta recebe. */
export function porConta(contasPorMidia) {
  const m = new Map();
  for (const l of contasPorMidia) for (const id of l) m.set(String(id), (m.get(String(id)) || 0) + 1);
  return m;
}

/**
 * O plano: publicações, rodadas, quando termina e o pico por conta em 24 h.
 * @param {object} p
 * @param {number} p.midias            quantas mídias
 * @param {string[]} p.contas          ids, na ordem
 * @param {string[][]} p.contasPorMidia
 * @param {number} p.porRodada
 * @param {number} p.intervaloMin      entre rodadas
 * @param {number} p.entreContasMin    entre uma conta e a próxima na rodada
 * @param {Date|null} p.inicio         null = agora
 * @param {boolean} p.loop
 */
export function plano({ contas, contasPorMidia, porRodada = 1, intervaloMin = 1, entreContasMin = 0, inicio = null, loop = false, agora = Date.now() }) {
  const n = Math.max(1, Math.floor(porRodada) || 1);
  const contagem = porConta(contasPorMidia);
  const maior = Math.max(0, ...contagem.values());
  const rodadas = Math.ceil(maior / n);
  const publicacoes = contasPorMidia.reduce((t, l) => t + l.length, 0);
  const espacoDaRodada = contas.length > 1 ? (contas.length - 1) * Math.max(0, entreContasMin) : 0;
  const comeca = inicio ? new Date(inicio).getTime() : agora;
  const duracaoMin = rodadas ? (rodadas - 1) * Math.max(1, intervaloMin) + espacoDaRodada : 0;
  const rodadasEm24h = Math.max(1, Math.floor(1440 / Math.max(1, intervaloMin)) + 1);
  const pico = Math.min(maior, n * rodadasEm24h);
  const semConta = contasPorMidia.filter(l => !l.length).length;
  return {
    publicacoes, rodadas, porConta: contagem, semConta,
    comecaEm: new Date(comeca), terminaEm: loop ? null : new Date(comeca + duracaoMin * 60_000),
    duracaoMin: loop ? null : duracaoMin, picoPorContaEm24h: pico,
  };
}

/** "30 min", "2 h", "1 dia", "1 dia e 6 h". */
export function rotuloDeMinutos(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `${m} min`;
  if (m < 1440) {
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  const d = Math.floor(m / 1440), h = Math.round((m % 1440) / 60);
  return `${d} ${d === 1 ? 'dia' : 'dias'}${h ? ` e ${h} h` : ''}`;
}

/** Melhor unidade para mostrar um intervalo (90 → 90 min; 120 → 2 h; 2880 → 2 dias). */
export function separarMinutos(min) {
  if (min >= 1440 && min % 1440 === 0) return { valor: min / 1440, unidade: 'd' };
  if (min >= 60 && min % 60 === 0) return { valor: min / 60, unidade: 'h' };
  return { valor: min, unidade: 'min' };
}
export const MINUTOS_DA_UNIDADE = { min: 1, h: 60, d: 1440 };

/** Atalhos de "Data e hora" (só os que ainda estão por vir). */
export function atalhosDeHorario(agora = new Date()) {
  const em = (dias, hora) => { const d = new Date(agora); d.setDate(d.getDate() + dias); d.setHours(hora, 0, 0, 0); return d; };
  return [
    ['Em 1 h', new Date(Math.ceil((agora.getTime() + 3_600_000) / 300_000) * 300_000)],
    ['Hoje 18:00', em(0, 18)],
    ['Hoje 21:00', em(0, 21)],
    ['Amanhã 09:00', em(1, 9)],
    ['Amanhã 12:00', em(1, 12)],
    ['Amanhã 18:00', em(1, 18)],
  ].filter(([, d]) => d.getTime() > agora.getTime() + 5 * 60_000);
}

/** Para o envio: o que vai no campo `contasPorMidia` (alinhado à ordem das mídias). */
export function contasPorMidiaParaEnvio(itens, contas, distribuicao, personalizadas) {
  if (distribuicao !== 'personalizada') return null;
  return contasDeCadaMidia(itens, contas.map(String), 'personalizada', personalizadas || {});
}
