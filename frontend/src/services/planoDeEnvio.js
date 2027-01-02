/**
 * Resumo do envio com as mesmas regras de distribuição e ritmo do worker.
 * O prazo é uma estimativa mínima: tempo de resposta e upload da Meta podem
 * aumentar a duração real.
 */

export const DISTRIBUICOES = [
  { id: 'todas', rotulo: 'Todas recebem tudo', dica: 'Cada mídia sai em todas as contas.' },
  { id: 'rodizio', rotulo: 'Rodízio', dica: '1ª mídia na 1ª conta, 2ª na 2ª… Nenhuma se repete.' },
  { id: 'blocos', rotulo: 'Em blocos', dica: 'As primeiras mídias na 1ª conta, as seguintes na 2ª…' },
  { id: 'deslocado', rotulo: 'Ordem diferente', dica: 'Todas recebem tudo, cada uma começando por uma mídia.' },
  { id: 'dividir', rotulo: 'Teste A/B', dica: 'Cada conta recebe uma mídia só, para comparar qual rende mais.' },
  { id: 'personalizada', rotulo: 'Eu escolho', dica: 'Você marca as contas de cada mídia.' },
];

/* As ordens de backend/src/services/ordemDasMidias.js. No upload direto tudo
   acabou de chegar: por data, daria a própria ordem da escolha. */
export const ORDENS = [
  { id: 'antigos_primeiro', rotulo: 'Mais antigas' },
  { id: 'recentes_primeiro', rotulo: 'Mais recentes' },
  { id: 'selecao', rotulo: 'Como escolhi' },
  { id: 'embaralhar', rotulo: 'Embaralhar' },
];
export const ORDENS_DO_UPLOAD = ORDENS.slice(2);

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
 * @param {number} p.intervaloMin      do começo de uma rodada ao da seguinte
 * @param {number} p.entreContasMin    entre uma conta e a próxima na rodada
 * @param {Date|null} p.inicio         null = agora
 * @param {boolean} p.loop
 */
export function plano({ contas, contasPorMidia, porRodada = 1, intervaloMin = 1, entreContasMin = 0, inicio = null, loop = false, filaDeslocada = false, agora = Date.now(), midias = 0 }) {
  const n = Math.max(1, Math.floor(porRodada) || 1);
  const ids = contas.map(String);
  const contagem = porConta(contasPorMidia);
  const maior = Math.max(0, ...contagem.values());
  const rodadas = ids.length
    ? filaDeslocada ? Math.ceil(Math.max(0, midias) / n) : Math.ceil(maior / n)
    : 0;
  // O worker fecha cada rodada com `porRodada` mídias por conta. Na fila
  // deslocada ele dá a volta no começo da fila quando a última fatia é curta.
  const porContaNoPlano = filaDeslocada
    ? new Map(ids.map(id => [id, rodadas * n]))
    : contagem;
  const publicacoes = filaDeslocada
    ? rodadas * n * ids.length
    : contasPorMidia.reduce((t, l) => t + l.length, 0);
  const intervaloRodadas = Math.max(1, Number(intervaloMin) || 1);
  const intervaloContas = Math.max(0, Number(entreContasMin) || 0);
  const comecaRaw = inicio ? new Date(inicio).getTime() : agora;
  const comeca = Number.isFinite(comecaRaw) ? comecaRaw : agora;
  const janelas = ids.map(() => ({ valores: new Array(1442), inicio: 0, tamanho: 0, pico: 0 }));
  const registrar = (indice, minuto) => {
    const fila = janelas[indice];
    while (fila.tamanho && minuto - fila.valores[fila.inicio] > 1440) {
      fila.inicio = (fila.inicio + 1) % fila.valores.length;
      fila.tamanho--;
    }
    fila.valores[(fila.inicio + fila.tamanho) % fila.valores.length] = minuto;
    fila.tamanho++;
    fila.pico = Math.max(fila.pico, fila.tamanho);
  };

  // A mesma pausa mínima de um minuto entre posts da mesma conta usada pelo
  // worker. As contas começam juntas se entreContasMin=0; com intervalo, cada
  // próxima começa no horário-alvo ou quando a fila anterior terminar.
  let fimMinimo = 0;
  for (let rodada = 0; rodada < rodadas; rodada++) {
    const quantidade = ids.map(id => filaDeslocada
      ? n
      : Math.max(0, Math.min(n, (porContaNoPlano.get(id) || 0) - rodada * n)));
    let fimDaRodada = fimMinimo;
    if (intervaloContas > 0) {
      let ordemAtiva = 0;
      let fimDaContaAnterior = fimMinimo;
      for (let i = 0; i < quantidade.length; i++) {
        const posts = quantidade[i];
        if (!posts) continue;
        const comecaConta = Math.max(fimMinimo + ordemAtiva * intervaloContas, fimDaContaAnterior);
        for (let post = 0; post < posts; post++) registrar(i, comecaConta + post);
        fimDaContaAnterior = comecaConta + posts - 1;
        fimDaRodada = fimDaContaAnterior;
        ordemAtiva++;
      }
    } else {
      for (let i = 0; i < quantidade.length; i++) {
        const posts = quantidade[i];
        if (!posts) continue;
        for (let post = 0; post < posts; post++) registrar(i, fimMinimo + post);
        fimDaRodada = Math.max(fimDaRodada, fimMinimo + posts - 1);
      }
    }
    // Rodada mais longa que o intervalo: a próxima começa 1 min depois dela.
    fimMinimo = rodada < rodadas - 1 ? Math.max(fimMinimo + intervaloRodadas, fimDaRodada + 1) : fimDaRodada;
  }
  const duracaoMin = rodadas ? fimMinimo : 0;
  const pico = Math.max(0, ...janelas.map(f => f.pico));
  const semConta = contasPorMidia.filter(l => !l.length).length;
  return {
    publicacoes, rodadas, porConta: porContaNoPlano, semConta,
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
