const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/** Situação de uma mídia ou de um envio → rótulo e tom do design system. */
export const ESTADOS = {
  pendente:    { rotulo: 'Na fila',    tom: 'neutral' },
  agendado:    { rotulo: 'Agendado',   tom: 'neutral' },
  aguardando:  { rotulo: 'Pendente',   tom: 'neutral' },
  processando: { rotulo: 'Publicando', tom: 'info' },
  concluido:   { rotulo: 'Publicado',  tom: 'success' },
  parcial:     { rotulo: 'Parcial',    tom: 'warning' },
  erro:        { rotulo: 'Falhou',     tom: 'danger' },
  pausado:     { rotulo: 'Pausado',    tom: 'warning' },
  cancelado:   { rotulo: 'Cancelado',  tom: 'neutral' },
};

const FORMATOS = {
  reel:  ['Reel', 'Reels'],
  post:  ['Post', 'Posts'],
  story: ['Story', 'Stories'],
};

export const nomeDoFormato = (formato, quantos = 1) => FORMATOS[formato]?.[quantos === 1 ? 0 : 1] || formato;

export const plural = (n, um, muitos) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : muitos}`;

/** "3 Reels", ou "3 mídias" quando o envio mistura formatos. */
export const contagemDeMidias = ({ midias, formatos }) => (formatos.length === 1
  ? `${midias.toLocaleString('pt-BR')} ${nomeDoFormato(formatos[0], midias)}`
  : plural(midias, 'mídia', 'mídias'));

/** O motivo chega emendado depois do "@conta: ", em minúscula. */
export const frase = texto => texto.charAt(0).toLocaleUpperCase('pt-BR') + texto.slice(1);

export const horaDe = quando => (quando ? new Date(quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

/* O servidor batiza o envio sem nome de "Post 29/12/2026, 22:46:49". */
const NOME_AUTOMATICO = /^(post|loop|envio|reels?|stor(?:y|ies))\s+\d{1,2}\/\d{1,2}\/\d{4}/i;

/** O nome que a pessoa deu, ou um que diga o que é: "3 Reels às 22:46". */
export function tituloDoEnvio(envio) {
  if (envio.nome && !NOME_AUTOMATICO.test(envio.nome)) return { titulo: envio.nome, proprio: true };
  const hora = horaDe(envio.quando);
  return { titulo: `${contagemDeMidias(envio)}${hora ? ` às ${hora}` : ''}`, proprio: false };
}

/** O nome que a pessoa deu ao envio de um registro; o automático só repete a data. */
export function nomeProprioDoEnvio(item) {
  const { titulo, proprio } = tituloDoEnvio({ nome: item.envio, quando: item.quando, midias: 1, formatos: [item.formato] });
  return proprio ? titulo : '';
}

export const vaiSair = item => !!item.quando && new Date(item.quando) > new Date();

/** A situação de um registro avulso: o "pendente" do banco pode ser pausado, agendado ou à espera da vez. */
export const situacaoDoRegistro = item => (item.status !== 'pendente' ? item.status
  : item.pausado ? 'pausado' : vaiSair(item) ? 'agendado' : 'aguardando');

/** "Hoje", "Ontem", "29 de dezembro" (com o ano quando não é o atual). */
export function diaDe(quando, agora = new Date()) {
  if (!quando) return 'Sem data';
  const d = new Date(quando);
  const meiaNoite = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const dias = Math.round((meiaNoite(d) - meiaNoite(agora)) / 86_400_000);
  if (dias === 0) return 'Hoje';
  if (dias === -1) return 'Ontem';
  if (dias === 1) return 'Amanhã';
  return d.toLocaleDateString('pt-BR', {
    day: 'numeric', month: 'long', ...(d.getFullYear() === agora.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** "às 14:40", "amanhã às 09:00", "em 5 de janeiro às 09:00". */
export function momentoDe(quando, agora = new Date()) {
  const dia = diaDe(quando, agora);
  const hora = `às ${horaDe(quando)}`;
  if (dia === 'Hoje') return hora;
  return `${['Ontem', 'Amanhã'].includes(dia) ? dia.toLowerCase() : `em ${dia}`} ${hora}`;
}

/* A hora marcada já passou, mas o servidor só pega a próxima em alguns segundos. */
const TOLERANCIA_MS = 2 * 60_000;

/** Quando sai o que está à espera: uma mídia ou um envio que ainda não começou. */
export function previsaoDe({ quando, pausado }, agora = new Date()) {
  if (pausado) return 'Pausado';
  const falta = quando ? new Date(quando) - agora : -Infinity;
  if (falta > 0) return `Sai ${momentoDe(quando, agora)}`;
  return falta > -TOLERANCIA_MS ? 'Sai em instantes' : 'Aguardando a vez';
}

/** O que acontece a seguir num envio em andamento. */
export function aSeguirNoEnvio({ jobId, situacao, proxima, comecou, restantes }, agora = new Date()) {
  if (situacao === 'pausado') return 'Pausado: nada sai até você retomar';
  const futura = proxima && new Date(proxima) > agora;
  if (situacao === 'processando') return futura && restantes > 0 ? `Publicando agora, próxima ${momentoDe(proxima, agora)}` : 'Publicando agora';
  if (!futura || !jobId) return previsaoDe({ quando: proxima }, agora);
  return `${comecou ? 'Próxima' : 'Começa'} ${momentoDe(proxima, agora)}`;
}

export const EM_ANDAMENTO = 'Em andamento e a seguir';

/** Linhas já ordenadas → [{ dia, itens }]. O que ainda vai sair fica num grupo só. */
export function agruparPorDia(lista, agora = new Date()) {
  const grupos = [];
  for (const item of lista) {
    const dia = item.emAndamento ? EM_ANDAMENTO : diaDe(item.quando, agora);
    if (grupos.at(-1)?.dia !== dia) grupos.push({ dia, itens: [] });
    grupos.at(-1).itens.push(item);
  }
  return grupos;
}

/** Quantos @ aparecem antes do "Ver as N contas". */
export const CONTAS_VISIVEIS = 12;

const ORDEM = ['erro', 'aviso', 'aguardando', 'cancelado', 'publicado'];

/** Contas da mídia agrupadas pelo que aconteceu; o mesmo motivo aparece uma vez só. */
export function agruparResultados(resultados) {
  const grupos = new Map();
  for (const r of resultados) {
    const chave = `${r.situacao}|${r.motivo}`;
    if (!grupos.has(chave)) grupos.set(chave, { chave, situacao: r.situacao, motivo: r.motivo, contas: [] });
    grupos.get(chave).contas.push(r);
  }
  return [...grupos.values()].sort((a, b) =>
    ORDEM.indexOf(a.situacao) - ORDEM.indexOf(b.situacao) || b.contas.length - a.contas.length);
}

/** Imagem da fila: arquivo nosso vai direto; a do Instagram passa pelo proxy. */
export function urlDaImagem(imagem) {
  if (!imagem) return null;
  return imagem.startsWith('http') ? `${API}/image-proxy?url=${encodeURIComponent(imagem)}` : `${API}${imagem}`;
}
