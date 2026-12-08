/**
 * Notificações agrupadas — a lógica do aviso que entra na tela e da lista do
 * sino, sem React (testável).
 *
 * Aviso na tela: o MAIS NOVO aparece na hora e substitui o anterior (antes,
 * uma fila mostrava um por vez, 6 s cada — com 30 contas publicando, o aviso
 * na tela já era de minutos atrás). Publicações em sequência viram UM aviso
 * ("Publicado em 8 contas"), que cresce enquanto elas chegam.
 *
 * Sino: filtros por tipo e as publicações seguidas juntas numa linha só,
 * que abre para mostrar cada conta.
 */

/** Publicações chegando dentro desta janela entram no mesmo aviso / linha. */
export const LOTE_MS = 90 * 1000;
const GRUPO_NA_LISTA_MS = 30 * 60 * 1000;

const PUBLICACOES = new Set(['postPublicado', 'envioIniciado', 'envioConcluido']);
const ALERTAS = new Set(['erroPublicacao', 'contaCaiu', 'cotaApi', 'sessoes', 'fila', 'erros', 'envioParado']);

/** 'publicacoes' | 'views' | 'alertas' | 'outras' */
export function categoriaDe(n) {
  const tipo = n?.eventType || '';
  if (PUBLICACOES.has(tipo)) return 'publicacoes';
  if (tipo === 'milestone' || ['contaViews', 'storyViews', 'contentViews', 'reach'].includes(n?.metricType)) return 'views';
  if (ALERTAS.has(tipo) || n?.tema === 'warning' || n?.prioridade === 'alta') return 'alertas';
  if (n?.efemera) return n.tema === 'warning' ? 'alertas' : n.tema === 'success' ? 'publicacoes' : 'outras';
  return 'outras';
}

export const FILTROS = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'naoLidas', rotulo: 'Não lidas' },
  { id: 'publicacoes', rotulo: 'Publicações' },
  { id: 'views', rotulo: 'Views' },
  { id: 'alertas', rotulo: 'Alertas' },
];

export function filtrar(itens, filtro) {
  if (filtro === 'todas') return itens;
  if (filtro === 'naoLidas') return itens.filter(n => !n.lidaEm);
  return itens.filter(n => categoriaDe(n) === filtro);
}

const tempo = n => new Date(n?.criadaEm || 0).getTime() || 0;
const arroba = u => (u ? `@${String(u).replace(/^@+/, '')}` : '');
const tipoDoConteudo = n => n?.metadados?.contentType || '';

function lista(contas) {
  const nomes = contas.map(c => arroba(c.username)).filter(Boolean);
  if (nomes.length <= 2) return nomes.join(' e ');
  return `${nomes.slice(0, 2).join(', ')} e mais ${nomes.length - 2}`;
}

/** O aviso agrupado de várias publicações. */
function loteDe(publicados, agora) {
  const contas = [];
  const vistas = new Set();
  for (const p of publicados) {
    const chave = p.username || p.accountId || p.id;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    contas.push({ username: p.username || '', avatar: p.avatar || '', accountId: p.accountId || null });
  }
  const tipos = [...new Set(publicados.map(tipoDoConteudo).filter(Boolean))];
  const maisNova = publicados[0];
  if (contas.length === 1) return { ...maisNova, lote: true, contas, ids: publicados.map(p => p.id), versao: agora };
  return {
    id: 'lote-publicado',
    lote: true,
    eventType: 'postPublicado',
    tema: 'success',
    titulo: `Publicado em ${contas.length} contas ✅`,
    mensagem: `${lista(contas)} publicaram${tipos.length === 1 ? ` (${tipos[0]})` : ''}.`,
    avatar: contas[0].avatar,
    username: '',
    contas,
    ids: publicados.map(p => p.id),
    criadaEm: maisNova.criadaEm,
    versao: agora,
  };
}

/**
 * O que fica na tela depois que `novas` chegaram.
 * @param {object|null} atual — o aviso na tela agora
 * @param {object[]} novas — as notificações que acabaram de chegar
 */
export function proximoAviso(atual, novas, agora = Date.now()) {
  const ordenadas = [...(novas || [])].sort((a, b) => tempo(b) - tempo(a));
  if (!ordenadas.length) return atual || null;
  const outras = ordenadas.filter(n => n.eventType !== 'postPublicado');
  // Um marco de views ou um alerta vale mais que "publicou": entra na frente.
  if (outras.length) return { ...outras[0], versao: agora };
  const continua = atual?.lote && agora - (atual.versao || 0) < LOTE_MS;
  const anteriores = continua ? (atual.contas || []).map(c => ({ ...c, id: `${c.username}` })) : [];
  return loteDe([...ordenadas, ...anteriores], agora);
}

/**
 * A lista do sino: publicações seguidas (até 30 min entre uma e outra, no
 * mesmo dia) viram uma linha de grupo. Tudo o mais passa como está.
 * @returns {Array<{grupo: false, item} | {grupo: true, id, itens, naoLidas, criadaEm}>}
 */
export function agruparLinhas(itens) {
  const saida = [];
  for (const n of itens) {
    const ultimo = saida[saida.length - 1];
    const ehPub = n.eventType === 'postPublicado';
    const anterior = ultimo && (ultimo.grupo ? ultimo.itens[ultimo.itens.length - 1] : ultimo.item);
    const junta = ehPub && anterior?.eventType === 'postPublicado'
      && new Date(anterior.criadaEm).toDateString() === new Date(n.criadaEm).toDateString()
      && Math.abs(tempo(anterior) - tempo(n)) <= GRUPO_NA_LISTA_MS;
    if (junta) {
      if (ultimo.grupo) ultimo.itens.push(n);
      else saida[saida.length - 1] = { grupo: true, id: `grupo-${ultimo.item.id}`, itens: [ultimo.item, n] };
    } else {
      saida.push({ grupo: false, item: n });
    }
  }
  return saida.map(l => (l.grupo
    ? { ...l, naoLidas: l.itens.filter(i => !i.lidaEm).length, criadaEm: l.itens[0].criadaEm }
    : l));
}

/** "@a, @b e mais 6" das contas de um grupo. */
export function resumoDeContas(itens) {
  const vistas = new Set();
  const contas = [];
  for (const i of itens) {
    if (!i.username || vistas.has(i.username)) continue;
    vistas.add(i.username);
    contas.push(i);
  }
  return { texto: lista(contas), total: contas.length || itens.length, contas };
}
