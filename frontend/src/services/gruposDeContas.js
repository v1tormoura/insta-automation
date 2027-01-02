/**
 * Grupos de contas e o dia de cada conta, do jeito que Contas e os seletores
 * (Postar, Stories, Top Posts) os leem. O servidor é quem conta: cada conta
 * chega com `grupoId` e `hoje: { publicadas, ultima, naFila }`.
 */
import api from './api';

/* As chaves de backend/src/services/gruposDeContas.js. Verde, âmbar e vermelho
   puros ficam de fora: no painel eles dizem o estado da conta. */
export const CORES = {
  azul:      'oklch(0.66 0.16 255)',
  ciano:     'oklch(0.72 0.12 220)',
  turquesa:  'oklch(0.70 0.11 188)',
  lima:      'oklch(0.74 0.16 122)',
  laranja:   'oklch(0.70 0.15 52)',
  rosa:      'oklch(0.67 0.20 352)',
  roxo:      'oklch(0.62 0.20 305)',
  cinza:     'oklch(0.62 0.02 270)',
};
export const corDoGrupo = grupo => CORES[grupo?.cor] || CORES.cinza;

export const TODAS = 'todas';
export const SEM_GRUPO = 'sem';

/** Todas as contas, em páginas de 500, com os grupos. */
export async function carregarContas() {
  const contas = [];
  let grupos = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const { data } = await api.get('/accounts', { params: { page, limit: 500 } });
    contas.push(...(data.accounts || []));
    grupos = data.grupos || [];
    pages = data.pagination?.pages || 1;
  }
  return { contas, grupos };
}

export function contasDoGrupo(contas, grupo) {
  if (grupo === TODAS) return contas;
  return contas.filter(c => (grupo === SEM_GRUPO ? !c.grupoId : c.grupoId === grupo));
}

export const publicouHoje = conta => (conta.hoje?.publicadas || 0) > 0;
const podePublicar = conta => conta.hasApiToken && !['banida', 'token_invalido', 'conta_pessoal'].includes(conta.healthStatus);

export function resumoDoDia(contas) {
  const publicaram = contas.filter(publicouHoje).length;
  const semNada = contas.filter(c => !publicouHoje(c) && !c.hoje?.naFila);
  return {
    total: contas.length, publicaram, faltam: contas.length - publicaram,
    naFila: contas.filter(c => !publicouHoje(c) && c.hoje?.naFila).length,
    // Quem dá para mandar agora sem repetir nem bater numa conta desconectada.
    paraPostar: semNada.filter(podePublicar).map(c => c.id),
  };
}

/** As contas em seções, na ordem dos grupos; "Sem grupo" por último. */
export function porGrupo(contas, grupos) {
  return [...grupos, { id: SEM_GRUPO, nome: 'Sem grupo', cor: 'cinza' }]
    .map(g => ({ ...g, contas: contasDoGrupo(contas, g.id) }))
    .filter(g => g.contas.length);
}

/** De que grupos são as contas escolhidas. Mais de um = seleção misturada. */
export function gruposDaSelecao(ids, contas, grupos) {
  if (!grupos?.length) return [];
  const escolhidas = new Set(ids.map(String));
  return porGrupo(contas.filter(c => escolhidas.has(String(c.id))), grupos);
}
