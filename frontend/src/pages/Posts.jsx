import './Posts.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, PanelsTopLeft, PenLine, Send } from 'lucide-react';
import api from '../services/api';
import { enviarMidias, LIMITE_POR_ENVIO } from '../services/enviarMidias';
import { useServerEvents } from '../services/useServerEvents';
import { useColunaPresa } from '../services/useColunaPresa';
import { momentoDe } from '../services/momento';
import { useLeituraLocal } from '../services/leituraLocal';
import { conferirEnvio, impede, problemaDeDuracao } from '../services/conferenciaDoEnvio';
import { contasDeCadaMidia, contasPorMidiaParaEnvio, plano } from '../services/planoDeEnvio';
import { previaDaLegenda } from '../services/previaDeLegenda';
import { soContasQueExistem, soPreferencias } from '../services/rascunhoDoPostar';
import { carregarContas, gruposDaSelecao } from '../services/gruposDeContas';
import { getCTASuffix, setCTASuffix, applyCTASuffix } from '../services/captionSuffix';
import { rodar, useTarefa, consumir } from '../services/tarefas';
import { useCotas } from '../services/useCotas';
import { MARCA_PADRAO } from '../services/marcaDagua';
import Toast from '../components/Toast';
import PageShell from '../components/PageShell';
import Segmentado from '../components/Segmentado';
import AccountPicker from '../components/AccountPicker';
import LibraryPickerModal from '../components/LibraryPickerModal';
import CapasPorPerfil from '../components/CapasPorPerfil';
import SeletorTipoPublicacao from '../components/SeletorTipoPublicacao';
import TituloDeCartao from '../components/TituloDeCartao';
import LogoNoVideo, { useLogo } from '../components/LogoNoVideo';
import ConfirmModal from '../components/ConfirmModal';
import ConfirmarMistura from '../components/contas/ConfirmarMistura';
import ConfiguracoesDeEnvio from '../components/envio/ConfiguracoesDeEnvio';
import ConferenciaDoEnvio from '../components/envio/ConferenciaDoEnvio';
import LegendaDoPost from '../components/envio/LegendaDoPost';
import MidiasDoEnvio from '../components/envio/MidiasDoEnvio';
import OrdemDasMidias from '../components/envio/OrdemDasMidias';
import PreviaDoPost from '../components/envio/PreviaDoPost';
import ResumoDoEnvio, { BotaoDePublicar } from '../components/envio/ResumoDoEnvio';
import UltimasPublicacoes from '../components/envio/UltimasPublicacoes';
import { plural } from '../utils/fila';
import { Button, Switch } from '../design/components';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const CHAVE_DO_RASCUNHO = 'posts_form_draft_v1';
const EH_VIDEO = /\.(mp4|mov|webm|avi|mkv|m4v)$/i;
const SEM_FIM = { carregando: false, fimEm: null, envio: null };

const enderecoDe = m => (m.url ? `${API}${m.url}` : `${API}/uploads/${m.filename || ''}`);
const categoriaDe = l => (l.category || 'Geral').trim() || 'Geral';
const chaveDoArquivo = f => `up-${f.name}-${f.size}-${f.lastModified}`;

/** Quando o envio começa (Date) — ou null para "agora". `sequencia`: depois do
    fim do último envio ativo das contas (`fimEm`) mais o intervalo. */
function inicioDoEnvio(modo, horas, escolhido, fimEm = null, intervaloMin = 1) {
  if (modo === 'sequencia') {
    return fimEm ? new Date(Math.max(Date.now() + 60_000, new Date(fimEm).getTime() + Math.max(1, intervaloMin) * 60_000)) : null;
  }
  if (modo === 'emHoras') return new Date(Date.now() + Math.max(1, Number(horas) || 1) * 3_600_000);
  if (modo === 'escolher' && escolhido) return new Date(escolhido);
  return null;
}

function Cartao({ id, icone, titulo, lado, children }) {
  return (
    <section id={`postar-${id}`} className="mf-card postar-cartao" aria-label={titulo}>
      <header><TituloDeCartao icone={icone}>{titulo}</TituloDeCartao>{lado}</header>
      <div className="postar-cartao__corpo">{children}</div>
    </section>
  );
}

/** Cartão que abre: capa e logo, que só parte dos envios usa. */
function Opcional({ icone, titulo, estado, children, ...resto }) {
  return (
    <details className="mf-card opcional" {...resto}>
      <summary><TituloDeCartao icone={icone}>{titulo}</TituloDeCartao><span className="mf-trunc">{estado}</span><ChevronDown size={16} aria-hidden="true" /></summary>
      <div>{children}</div>
    </details>
  );
}

const Grupo = ({ icone: Icone, children }) => <h2 className="postar-grupo"><span><Icone size={14} aria-hidden="true" /></span>{children}</h2>;

export default function Posts() {
  const navigate = useNavigate();
  const { state: vindoDe } = useLocation();
  const [postType, setPostType] = useState('reel');
  const [accounts, setAccounts] = useState([]);
  const [grupos, setGrupos] = useState([]);
  const [legends, setLegends] = useState([]);
  const [caption, setCaption] = useState('');
  const [selectedAccounts, setSelectedAccounts] = useState([]);

  const [mediaSource, setMediaSource] = useState('upload');
  const [media, setMedia] = useState([]);
  const [libraryMedia, setLibraryMedia] = useState([]);
  const [naPrevia, setNaPrevia] = useState('');
  const arquivoInput = useRef(null);
  const [aberto, setAberto] = useState(null);   // biblioteca aberta para: 'midias', 'capa' ou o id de uma conta
  /* O que o servidor recusou no último envio, por chave da mídia. */
  const [recusadas, setRecusadas] = useState({});

  /* A capa geral (arquivo do aparelho ou da biblioteca) e, por cima dela, a de
     cada perfil: { [accountId]: { arquivo? (biblioteca), file? (upload), url, rotulo } }. */
  const [cover, setCover] = useState(null);
  const [previewCapa, setPreviewCapa] = useState('');
  const [coverLibFile, setCoverLibFile] = useState(null);
  const [capaPorPerfil, setCapaPorPerfil] = useState(false);
  const [capasPorConta, setCapasPorConta] = useState({});
  useEffect(() => {
    if (!cover) { setPreviewCapa(''); return undefined; }
    const url = URL.createObjectURL(cover);
    setPreviewCapa(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);
  const capaGeral = cover ? previewCapa : coverLibFile ? enderecoDe(coverLibFile) : '';

  const [scheduledAt, setScheduledAt] = useState('');
  const [inicioEscolhido, setInicioEscolhido] = useState('agora');
  const [horasDepois, setHorasDepois] = useState(3);
  const [intervalMins, setIntervalMins] = useState(3);   // backend exige >= 1
  const [intervaloLigado, setIntervaloLigado] = useState(false);
  const [intervaloEntreContas, setIntervaloEntreContas] = useState(0);
  const [simultaneousLimit, setSimultaneousLimit] = useState(1);
  const [distribuicao, setDistribuicao] = useState('todas');
  const [personalizadas, setPersonalizadas] = useState({});
  const [ordemDasMidias, setOrdemDasMidias] = useState('antigos_primeiro');
  const [midiasAleatorias, setMidiasAleatorias] = useState(false);
  const [loopInfinito, setLoopInfinito] = useState(false);
  const [marcaDagua, setMarcaDagua] = useState(MARCA_PADRAO);
  const [logoSalvo, setLogoSalvo] = useLogo();

  /* Sortear uma legenda da biblioteca A CADA POST (o worker sorteia, sem
     repetir em sequência). O texto escrito é a reserva. */
  const [legendaAleatoria, setLegendaAleatoria] = useState({ ativa: false, categoria: '' });
  const [ctaSuffix, setCtaSuffixState] = useState(() => getCTASuffix());
  const updateCtaSuffix = patch => {
    const next = { ...ctaSuffix, ...patch };
    setCtaSuffixState(next);
    setCTASuffix(next);
  };

  const [fimDaFila, setFimDaFila] = useState(SEM_FIM);
  const [toast, setToast] = useState(null);
  const [confirmarSemLegenda, setConfirmarSemLegenda] = useState(false);
  const [mistura, setMistura] = useState(null);
  /* O envio roda FORA da tela (services/tarefas): sair do Postar não o perde,
     e ao voltar a tela lê o progresso daqui. */
  const tarefaDeEnvio = useTarefa('postar');
  const posting = tarefaDeEnvio?.fase === 'rodando';
  const [posted, setPosted] = useState(false);
  const [colunaDeEnvio, rolarAte] = useColunaPresa();

  /* ── O rascunho ───────────────────────────────────────────────────────── */
  const rascunhoLido = useRef(false);
  const pularPrimeira = useRef(true);
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(CHAVE_DO_RASCUNHO) || '{}');
      if (d.caption !== undefined) setCaption(d.caption);
      if (d.postType) setPostType(d.postType);
      if (d.intervalMins !== undefined) setIntervalMins(d.intervalMins);
      if (d.simultaneousLimit !== undefined) setSimultaneousLimit(d.simultaneousLimit);
      if (Array.isArray(d.selectedAccounts) && d.selectedAccounts.length) setSelectedAccounts(d.selectedAccounts);
      if (d.mediaSource) setMediaSource(d.mediaSource);
      if (d.ordemDasMidias) setOrdemDasMidias(d.ordemDasMidias);
      if (d.midiasAleatorias !== undefined) setMidiasAleatorias(!!d.midiasAleatorias);
      if (d.distribuicao) setDistribuicao(d.distribuicao);
      else if (d.rodizioDeMidias) setDistribuicao('deslocado');
      if (d.intervaloLigado !== undefined) setIntervaloLigado(!!d.intervaloLigado);
      if (d.loopInfinito !== undefined) setLoopInfinito(!!d.loopInfinito);
      if (d.marcaDagua) setMarcaDagua({ ...MARCA_PADRAO, ...d.marcaDagua });
      if (d.intervaloEntreContas !== undefined) setIntervaloEntreContas(Math.min(1440, Math.max(0, Number(d.intervaloEntreContas) || 0)));
      if (d.legendaAleatoria && typeof d.legendaAleatoria === 'object') setLegendaAleatoria({ ativa: !!d.legendaAleatoria.ativa, categoria: String(d.legendaAleatoria.categoria || '') });
      if (d.capaPorPerfil !== undefined) setCapaPorPerfil(!!d.capaPorPerfil);
      if (d.capasPorConta && typeof d.capasPorConta === 'object') {
        setCapasPorConta(Object.fromEntries(Object.entries(d.capasPorConta).filter(([, c]) => c?.arquivo)
          .map(([id, c]) => [id, { arquivo: c.arquivo, url: c.url || '', rotulo: c.rotulo || c.arquivo }])));
      }
    } catch { /* rascunho estragado: começa do zero */ }
    // "Postar nas que faltam", em Contas: a escolha de lá vale no lugar da do rascunho.
    if (vindoDe?.contas?.length) {
      setSelectedAccounts(vindoDe.contas);
      navigate('.', { replace: true, state: null });
    }
    rascunhoLido.current = true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- só ao abrir a tela

  useEffect(() => {
    if (!rascunhoLido.current || pularPrimeira.current) { pularPrimeira.current = false; return; }
    try {
      localStorage.setItem(CHAVE_DO_RASCUNHO, JSON.stringify({
        caption, postType, intervalMins, simultaneousLimit, selectedAccounts, mediaSource,
        ordemDasMidias, midiasAleatorias, loopInfinito, marcaDagua,
        intervaloEntreContas, legendaAleatoria, capaPorPerfil, distribuicao, intervaloLigado,
        /* Só o que veio da biblioteca: um arquivo do computador não sobrevive ao refresh. */
        capasPorConta: Object.fromEntries(Object.entries(capasPorConta).filter(([, c]) => c?.arquivo)
          .map(([id, c]) => [id, { arquivo: c.arquivo, url: c.url, rotulo: c.rotulo }])),
      }));
    } catch { /* sem espaço no navegador: segue sem rascunho */ }
  }, [caption, postType, intervalMins, simultaneousLimit, selectedAccounts, mediaSource, ordemDasMidias, midiasAleatorias, loopInfinito, marcaDagua, intervaloEntreContas, legendaAleatoria, capaPorPerfil, capasPorConta, distribuicao, intervaloLigado]);

  /* ── O que vem do servidor ────────────────────────────────────────────── */
  async function load() {
    /* Separadas: uma que falhe não pode esvaziar a outra. */
    const [contasR, legendasR] = await Promise.allSettled([carregarContas(), api.get('/legends')]);
    if (contasR.status === 'fulfilled') {
      const { contas, grupos: meusGrupos } = contasR.value;
      setAccounts(contas);
      setGrupos(meusGrupos);
      setSelectedAccounts(ids => soContasQueExistem(ids, contas));
    } else console.warn('[Posts] falha ao carregar contas:', contasR.reason?.message);
    if (legendasR.status === 'fulfilled') setLegends(Array.isArray(legendasR.value.data) ? legendasR.value.data : []);
  }
  const recarregar = useRef(load);
  recarregar.current = load;
  useServerEvents(['posts', 'accounts'], () => load());
  useEffect(() => { recarregar.current(); const t = setInterval(() => recarregar.current(), 30000); return () => clearInterval(t); }, []);
  const { cotas, limite: limiteDaCota } = useCotas();

  /* Começar depois do último envio: quando ele termina nestas contas. */
  const chaveDasContas = selectedAccounts.join(',');
  useEffect(() => {
    if (inicioEscolhido !== 'sequencia' || !chaveDasContas) { setFimDaFila(SEM_FIM); return undefined; }
    let vivo = true;
    setFimDaFila(f => ({ ...f, carregando: true }));
    api.get('/posts/fim-da-fila', { params: { contas: chaveDasContas } })
      .then(({ data }) => vivo && setFimDaFila({ carregando: false, fimEm: data?.fimEm || null, envio: data?.envio || null }))
      .catch(() => vivo && setFimDaFila(SEM_FIM));
    return () => { vivo = false; };
  }, [inicioEscolhido, chaveDasContas]);

  /* ── O envio, montado ─────────────────────────────────────────────────── */
  const doUpload = mediaSource !== 'library';
  const leituras = useLeituraLocal(media);
  /* Na ordem em que vão para o servidor: é a posição que ele devolve quando recusa uma. */
  const itens = useMemo(() => (doUpload
    ? media.map(f => ({ key: chaveDoArquivo(f), rotulo: f.name, video: !!f.type?.startsWith('video/'), arquivo: f, ...leituras.get(f) }))
    : libraryMedia.map(m => {
      const video = EH_VIDEO.test(m.filename || '');
      const src = enderecoDe(m);
      return { key: `lib-${m.id}`, rotulo: m.originalName || m.filename || 'mídia', video, src, miniatura: video ? `${API}/uploads/${(m.filename || '').replace(/\.[^.]+$/, '')}.thumb.jpg` : src };
    })), [doUpload, media, leituras, libraryMedia]);
  const motivos = useMemo(() => Object.fromEntries(itens
    .map(it => [it.key, recusadas[it.key] || (it.video ? problemaDeDuracao(it.duracao, postType) : null)]).filter(([, m]) => m)), [itens, recusadas, postType]);

  const contas = useMemo(() => selectedAccounts.map(id => accounts.find(a => String(a.id) === String(id))).filter(Boolean), [selectedAccounts, accounts]);
  const variasContas = selectedAccounts.length > 1;
  const divisao = variasContas ? distribuicao : 'todas';
  const porRodada = Math.max(1, Math.min(Math.floor(Number(simultaneousLimit) || 1), Math.max(1, itens.length)));
  const intervalo = intervaloLigado ? intervalMins : 1;
  const entreContas = variasContas ? intervaloEntreContas : 0;
  const comeca = inicioDoEnvio(inicioEscolhido, horasDepois, scheduledAt, fimDaFila.fimEm, intervalo);
  const comecaMin = Math.floor((comeca?.getTime() || Date.now()) / 60_000);
  const temInicio = Boolean(comeca);
  const resumo = useMemo(() => {
    const ids = selectedAccounts.map(String);
    return plano({
      midias: itens.length, contas: ids, contasPorMidia: contasDeCadaMidia(itens, ids, divisao, personalizadas), porRodada, intervaloMin: intervalo,
      entreContasMin: entreContas, inicio: temInicio ? new Date(comecaMin * 60_000) : null, agora: comecaMin * 60_000, loop: loopInfinito, filaDeslocada: divisao === 'deslocado',
    });
  }, [itens, selectedAccounts, divisao, personalizadas, porRodada, intervalo, entreContas, temInicio, comecaMin, loopInfinito]);

  const story = postType === 'story';
  const comCapa = !story && (postType === 'reel' || itens.some(it => it.video));
  const legendasAtivas = useMemo(() => legends.filter(l => l.isActive !== false && String(l.text || '').trim()), [legends]);
  const categorias = [...legendasAtivas.reduce((m, l) => m.set(categoriaDe(l), (m.get(categoriaDe(l)) || 0) + 1), new Map())].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  const noSorteio = legendasAtivas.filter(l => !legendaAleatoria.categoria || categoriaDe(l) === legendaAleatoria.categoria);
  const textoFinal = applyCTASuffix(caption, ctaSuffix);
  const sorteando = legendaAleatoria.ativa && noSorteio.length > 0;
  const legendaDe = conta => previaDaLegenda(sorteando ? applyCTASuffix(noSorteio[0].text, ctaSuffix) : textoFinal, conta).trim();
  const logo = marcaDagua.ativa && marcaDagua.logo && logoSalvo?.url
    ? { url: `${API}${logoSalvo.url}`, canto: marcaDagua.logoCanto, tamanho: marcaDagua.logoTamanho, opacidade: marcaDagua.opacidade } : null;
  const capaDe = conta => (comCapa ? (capaPorPerfil && capasPorConta[String(conta?.id)]?.url) || capaGeral : '') || null;

  const conferir = () => conferirEnvio({
    itens, motivos, contas, postType, legenda: textoFinal, sorteio: { ativa: legendaAleatoria.ativa, quantas: noSorteio.length },
    inicioModo: inicioEscolhido, agendadoEm: scheduledAt, resumo, limiteDaCota,
  });
  const achados = conferir();

  /* ── Ações ────────────────────────────────────────────────────────────── */
  function showToast(type, title, message) {
    setToast({ type, title, message });
    setTimeout(() => setToast(null), type === 'error' ? 8000 : 3500);
  }
  const irPara = onde => rolarAte(document.getElementById(`postar-${onde}`));

  function juntarArquivos(arquivos) {
    if (!doUpload) setMediaSource('upload');
    const ja = new Set(media.map(chaveDoArquivo));
    const novos = arquivos.filter(f => { const k = chaveDoArquivo(f); if (ja.has(k)) return false; ja.add(k); return true; });
    if (novos.length) setMedia(m => [...m, ...novos]);
    const repetidos = arquivos.length - novos.length;
    if (repetidos) showToast('warning', 'Arquivo repetido', `${plural(repetidos, 'arquivo já estava', 'arquivos já estavam')} na lista e não ${repetidos === 1 ? 'entrou' : 'entraram'} de novo.`);
  }
  function tirarMidias(chaves = itens.map(it => it.key)) {
    const fora = new Set(chaves);
    if (doUpload) setMedia(m => m.filter(f => !fora.has(chaveDoArquivo(f))));
    else setLibraryMedia(m => m.filter(x => !fora.has(`lib-${x.id}`)));
    setRecusadas(r => Object.fromEntries(Object.entries(r).filter(([k]) => !fora.has(k))));
  }
  function escolherDaBiblioteca(escolhidos) {
    if (aberto === 'midias') {
      setMediaSource('library');
      setLibraryMedia(antes => [...new Map([...antes, ...escolhidos].map(m => [m.id, m])).values()]);
      return;
    }
    const item = escolhidos.find(i => i?.filename);
    if (!item) { if (escolhidos.length) showToast('error', 'Capa inválida', 'Esse item da biblioteca está sem arquivo. Escolha outro.'); return; }
    if (aberto === 'capa') { setCoverLibFile(item); setCover(null); }
    else setCapasPorConta(p => ({ ...p, [aberto]: { arquivo: item.filename, url: enderecoDe(item), rotulo: item.originalName || item.filename } }));
  }

  async function createPost(e, { semLegenda = false, misturar = false } = {}) {
    e?.preventDefault();
    if (posting) return undefined;
    const agora = conferir();
    const impedimento = agora.find(impede);
    if (impedimento) { irPara(impedimento.onde); return showToast('warning', 'Falta um detalhe', impedimento.texto); }
    if (!story && !textoFinal.trim() && !sorteando && !semLegenda) return setConfirmarSemLegenda(true);
    const misturados = gruposDaSelecao(selectedAccounts, accounts, grupos);
    if (misturados.length > 1 && !misturar) return setMistura(misturados);

    /* Envio grande: sobe em lotes temporários e associa os arquivos ao envio. */
    const passaDoLimite = doUpload && media.reduce((s, f) => s + f.size, 0) + (cover?.size || 0) > LIMITE_POR_ENVIO;
    const form = new FormData();
    if (!doUpload) form.append('mediaIds', JSON.stringify(libraryMedia.map(m => m.id)));
    else if (!passaDoLimite) media.forEach(file => form.append('media', file));

    if (comCapa) {
      if (cover) form.append('cover', cover);
      else if (coverLibFile?.filename) form.append('coverFilename', coverLibFile.filename);
      /* Capa por perfil: uploads vão em `capas` e a lista diz qual conta recebe
         qual, por `indice` (upload) ou `arquivo` (biblioteca). */
      if (capaPorPerfil) {
        const capas = [];
        let indice = 0;
        for (const [accountId, c] of Object.entries(capasPorConta)) {
          if (!selectedAccounts.includes(accountId) || !c) continue;
          if (c.file) { form.append('capas', c.file); capas.push({ accountId, indice: indice++ }); }
          else if (c.arquivo) capas.push({ accountId, arquivo: c.arquivo });
        }
        if (capas.length) form.append('capasPorConta', JSON.stringify(capas));
      }
    }

    form.append('caption', story ? '' : textoFinal);
    /* O final fixo vai SEPARADO no sorteio: o worker o cola na legenda sorteada. */
    if (!story && legendaAleatoria.ativa) {
      form.append('legendaAleatoria', JSON.stringify({
        ativa: true, categoria: legendaAleatoria.categoria || '', sufixo: ctaSuffix.enabled && ctaSuffix.text.trim() ? ctaSuffix.text : '',
      }));
    }
    form.append('postType', postType);
    form.append('accounts', JSON.stringify(selectedAccounts));
    form.append('intervalMinutes', intervalo);
    form.append('intervaloEntreContas', entreContas);
    form.append('simultaneousLimit', porRodada);
    form.append('ordemDasMidias', ordemDasMidias);
    form.append('midiasAleatorias', String(midiasAleatorias));
    form.append('distribuicao', divisao);
    const personalizada = contasPorMidiaParaEnvio(itens, selectedAccounts, divisao, personalizadas);
    if (personalizada) form.append('contasPorMidia', JSON.stringify(personalizada));
    form.append('loopInfinito', String(loopInfinito));
    if (marcaDagua.ativa) form.append('marcaDagua', JSON.stringify(marcaDagua));

    /* Recalculado no clique: "daqui a 3 horas" conta a partir de agora, e a
       sequência relê o fim do último envio dessas contas. */
    let { fimEm } = fimDaFila;
    if (inicioEscolhido === 'sequencia') {
      try { fimEm = (await api.get('/posts/fim-da-fila', { params: { contas: chaveDasContas } })).data?.fimEm || null; } catch { /* usa o que a tela mostrou */ }
    }
    const quando = inicioDoEnvio(inicioEscolhido, horasDepois, scheduledAt, fimEm, intervalo);
    if (quando) form.append('scheduledAt', quando.toISOString());

    const oque = `${plural(itens.length, 'mídia', 'mídias')} em ${plural(selectedAccounts.length, 'conta', 'contas')}`;
    const fim = {
      mensagem: quando ? 'Envio agendado' : loopInfinito ? 'Repetição iniciada' : 'Envio na fila',
      dados: { detalhe: loopInfinito ? `${oque}, repetindo sem parar.` : `${plural(resumo.publicacoes, 'publicação', 'publicações')}: ${oque}.` },
    };
    setRecusadas({});
    rodar('postar', { rotulo: `Enviando ${oque}`, rota: '/posts', etapa: 'Subindo os arquivos', dados: { local: true } }, async progresso => {
      if (passaDoLimite) {
        const subidas = await enviarMidias(media, {
          temporario: true,
          aoProgredir: (env, tot) => progresso({ pct: tot ? Math.min(99, Math.round((env / tot) * 95)) : null, etapa: 'Subindo os arquivos' }),
        });
        form.append('arquivosTemporarios', JSON.stringify(subidas.map(m => m.filename)));
      }
      await api.post('/posts', form, {
        onUploadProgress: ev => { if (!passaDoLimite && ev.total) progresso({ pct: Math.min(99, Math.round((ev.loaded / ev.total) * 100)), etapa: ev.loaded >= ev.total ? 'Conferindo as mídias' : 'Subindo os arquivos' }); },
      });
      // O que era deste envio sai do rascunho já: se a tela não estiver aberta, ela volta limpa.
      try { localStorage.setItem(CHAVE_DO_RASCUNHO, JSON.stringify(soPreferencias(JSON.parse(localStorage.getItem(CHAVE_DO_RASCUNHO) || '{}')))); } catch { /* segue */ }
      return fim;
    }).catch(() => { /* o erro chega pela tarefa (efeito abaixo) */ });
    return undefined;
  }

  /** O que era DESTE envio volta ao zero; as preferências (intervalo, logo…) ficam. */
  function limparFormulario() {
    setCaption(''); setMedia([]); setLibraryMedia([]); setCover(null); setCoverLibFile(null);
    setCapasPorConta({}); setCapaPorPerfil(false); setSelectedAccounts([]); setPersonalizadas({});
    setScheduledAt(''); setInicioEscolhido('agora'); setLoopInfinito(false);
    setLegendaAleatoria(l => ({ ...l, ativa: false }));
  }

  /* O fim do envio, com a tela aberta na hora ou ao voltar para ela depois. */
  useEffect(() => {
    if (!tarefaDeEnvio || tarefaDeEnvio.fase === 'rodando') return;
    if (tarefaDeEnvio.fase === 'ok') {
      limparFormulario();
      showToast('success', tarefaDeEnvio.mensagem || 'Envio na fila', tarefaDeEnvio.dados?.detalhe || '');
      setPosted(true);
      setTimeout(() => setPosted(false), 2500);
      load();
    } else {
      const problemas = tarefaDeEnvio.dados?.problemas || [];
      if (problemas.length) {
        setRecusadas(Object.fromEntries(problemas.map(p => [itens[p.posicao]?.key, `${p.motivo.charAt(0).toUpperCase()}${p.motivo.slice(1)}.`]).filter(([k]) => k)));
        irPara('midia');
      }
      showToast('error', 'O envio não saiu', tarefaDeEnvio.mensagem || 'Erro ao criar o envio.');
    }
    consumir('postar');
  }, [tarefaDeEnvio]); // eslint-disable-line react-hooks/exhaustive-deps

  const capasProprias = contas.filter(c => capasPorConta[String(c.id)]).length;
  const estadoDaCapa = capaPorPerfil ? `Por perfil (${capasProprias} de ${contas.length})` : capaGeral ? 'Uma para todas' : 'Primeiro quadro do vídeo';

  const passos = [
    { onde: 'midia', rotulo: 'Mídia', pronto: plural(itens.length, 'pronta', 'prontas') },
    !story && { onde: 'legenda', rotulo: 'Legenda', pronto: sorteando ? `Sorteada entre ${noSorteio.length}` : `${textoFinal.trim().length.toLocaleString('pt-BR')} caracteres` },
    { onde: 'contas', rotulo: 'Contas', pronto: plural(contas.length, 'escolhida', 'escolhidas') },
    { onde: 'envio', rotulo: 'Horário', pronto: `Começa ${momentoDe(comeca)}` },
  ].filter(Boolean);
  const botao = { tarefa: tarefaDeEnvio, enviado: posted, agendado: temInicio };

  return (
    <>
      <Toast toast={toast} onClose={() => setToast(null)} />
      <ConfirmModal open={confirmarSemLegenda} tone="primary" title="Publicar sem legenda?"
        message={legendaAleatoria.ativa
          ? `O sorteio está ligado, mas não há nenhuma legenda ativa${legendaAleatoria.categoria ? ` em ${legendaAleatoria.categoria}` : ' na biblioteca'}.`
          : 'A caixa de legenda está vazia. Depois de publicado, só dá para colocar a legenda pelo app do Instagram.'}
        confirmLabel="Publicar sem legenda" cancelLabel="Voltar e escrever"
        onCancel={() => { setConfirmarSemLegenda(false); irPara('legenda'); }}
        onConfirm={() => { setConfirmarSemLegenda(false); createPost(null, { semLegenda: true }); }} />
      <ConfirmarMistura grupos={mistura} aoCancelar={() => setMistura(null)}
        aoConfirmar={() => { setMistura(null); createPost(null, { semLegenda: true, misturar: true }); }} />
      {aberto && (
        <LibraryPickerModal {...(aberto === 'midias' ? {} : { mode: 'single', accept: 'image' })}
          onClose={() => setAberto(null)} onConfirm={escolherDaBiblioteca} />
      )}

      <PageShell icon={<PanelsTopLeft size={18} />} title="Painel de Publicação" subtitle="Publicações em tempo real · múltiplas contas" accent="purple"
        actions={<><Link to="/fila" className="mf-btn mf-btn--ghost">Ver a fila</Link><BotaoDePublicar {...botao} curto form="postform" /></>}>
        {posting && (
          <div role="status" className="enviando" data-envio-em-andamento>
            <span className="mf-spin" aria-hidden="true" />
            <div>
              <strong>{tarefaDeEnvio.rotulo}{tarefaDeEnvio.pct != null ? `: ${tarefaDeEnvio.pct}%` : ''}</strong>
              <span>{tarefaDeEnvio.etapa || 'Em andamento'}. Pode usar outras telas; só não feche esta aba.</span>
              <i><b style={{ width: `${tarefaDeEnvio.pct ?? 10}%` }} /></i>
            </div>
          </div>
        )}

        <form id="postform" onSubmit={createPost}>
          <div className="postar-coluna">
            <Grupo icone={PenLine}>Compor</Grupo>
            <Cartao id="midia" icone="midia" titulo="Mídia" lado={(
              <Segmentado rotulo="Origem da mídia" valor={doUpload ? 'upload' : 'library'} onChange={setMediaSource}
                opcoes={[{ value: 'upload', label: 'Do aparelho' }, { value: 'library', label: 'Biblioteca' }]} />
            )}>
              <SeletorTipoPublicacao valor={postType} onChange={t => { setPostType(t); setRecusadas({}); }} />
              <input ref={arquivoInput} type="file" accept="image/*,video/*" multiple hidden
                onChange={e => { juntarArquivos(Array.from(e.target.files || [])); e.target.value = ''; }} />
              <MidiasDoEnvio itens={itens} motivos={motivos} naPrevia={naPrevia || itens[0]?.key} doUpload={doUpload}
                onArquivos={juntarArquivos} onEscolherArquivos={() => arquivoInput.current?.click()} onAbrirBiblioteca={() => setAberto('midias')}
                onVer={setNaPrevia} onRemover={k => tirarMidias([k])} onLimpar={tirarMidias} />
              <OrdemDasMidias quantas={itens.length} doUpload={doUpload} loop={loopInfinito} onLoop={setLoopInfinito}
                ordem={midiasAleatorias ? 'embaralhar' : ordemDasMidias}
                onOrdem={id => { setMidiasAleatorias(id === 'embaralhar'); if (id !== 'embaralhar') setOrdemDasMidias(id); }} />
            </Cartao>

            {!story && (
              <Cartao id="legenda" icone="legenda" titulo="Legenda">
                <LegendaDoPost texto={caption} onTexto={setCaption} completa={textoFinal} legendas={legendasAtivas} categorias={categorias}
                  sorteio={legendaAleatoria} onSorteio={setLegendaAleatoria} noSorteio={noSorteio.length}
                  sufixo={ctaSuffix} onSufixo={updateCtaSuffix} aoGerenciar={() => navigate('/legends')} />
              </Cartao>
            )}

            {comCapa && (
              <Opcional icone="capa" titulo="Capa do Reel" estado={estadoDaCapa}>
                <div className="capa-geral">
                  {capaGeral && <img src={capaGeral} alt="Capa escolhida" />}
                  <Button size="sm" onClick={() => setAberto('capa')}>Da biblioteca</Button>
                  <label className="mf-btn mf-btn--secondary mf-btn--sm">
                    <input type="file" accept="image/*" hidden onChange={e => { setCover(e.target.files?.[0] || null); setCoverLibFile(null); e.target.value = ''; }} />
                    Do aparelho
                  </label>
                  {capaGeral && <Button variant="ghost" size="sm" onClick={() => { setCover(null); setCoverLibFile(null); }}>Tirar</Button>}
                </div>
                <label className="opcional__chave"><Switch size="sm" checked={capaPorPerfil} onChange={setCapaPorPerfil} label="Uma capa para cada perfil" />Uma capa para cada perfil</label>
                {capaPorPerfil && (
                  <CapasPorPerfil contas={contas} capas={capasPorConta} capaGeralUrl={capaGeral} onBiblioteca={setAberto}
                    onArquivo={(id, f) => setCapasPorConta(p => ({ ...p, [id]: { file: f, url: URL.createObjectURL(f), rotulo: f.name } }))}
                    onLimpar={id => setCapasPorConta(p => Object.fromEntries(Object.entries(p).filter(([k]) => k !== id)))} />
                )}
              </Opcional>
            )}
            {/* O logo vai como marca d'água sem o @: o servidor o desenha em cada vídeo e foto (marcaDagua.js). */}
            <Opcional icone="marca" titulo="Logo no vídeo" estado={logo ? 'Em todas as mídias' : 'Desligado'} data-logo-postar>
              <LogoNoVideo logo={logoSalvo} setLogo={setLogoSalvo}
                valor={{ ativa: marcaDagua.ativa && marcaDagua.logo, canto: marcaDagua.logoCanto, tamanho: marcaDagua.logoTamanho, opacidade: marcaDagua.logo ? marcaDagua.opacidade : 90 }}
                onChange={v => setMarcaDagua({ ...MARCA_PADRAO, ativa: v.ativa, arroba: false, logo: v.ativa, logoCanto: v.canto, logoTamanho: v.tamanho, opacidade: v.opacidade })} />
            </Opcional>

            <Cartao id="previa" icone="previa" titulo="Prévia">
              <PreviaDoPost itens={itens} atual={naPrevia} onAtual={setNaPrevia} postType={postType} contas={contas}
                legendaDe={legendaDe} sorteada={sorteando} capaDe={capaDe} logo={logo} />
              <ConferenciaDoEnvio passos={passos} achados={achados} aoIr={irPara} />
            </Cartao>
          </div>

          <div className="postar-coluna" ref={colunaDeEnvio}>
            <Grupo icone={Send}>Enviar</Grupo>
            <Cartao id="contas" icone="contas" titulo="Contas">
              <AccountPicker cotas={cotas} accounts={accounts} grupos={grupos} selected={selectedAccounts} onChange={setSelectedAccounts} />
            </Cartao>

            <Cartao id="envio" icone="envio" titulo="Configurações de envio">
              <ConfiguracoesDeEnvio
                inicio={{
                  modo: inicioEscolhido, onModo: id => { setInicioEscolhido(id); if (id !== 'escolher') setScheduledAt(''); },
                  agendadoEm: scheduledAt, onAgendadoEm: setScheduledAt, horas: horasDepois, onHoras: setHorasDepois, comeca, fimDaFila,
                }}
                intervalo={intervaloLigado ? intervalMins : 0} onIntervalo={m => { setIntervaloLigado(m > 0); if (m > 0) setIntervalMins(m); }}
                entreContas={intervaloEntreContas} onEntreContas={setIntervaloEntreContas}
                porRodada={porRodada} onPorRodada={setSimultaneousLimit}
                distribuicao={distribuicao} onDistribuicao={setDistribuicao} personalizadas={personalizadas} onPersonalizadas={setPersonalizadas}
                itens={itens} contas={contas} porConta={resumo.porConta} />
              <ResumoDoEnvio resumo={resumo} midias={itens.length} contas={contas.length} loop={loopInfinito} intervalo={intervalo} comeca={comeca} />
            </Cartao>

            <div className="postar-publicar mf-card">
              <BotaoDePublicar {...botao} quantas={contas.length && !loopInfinito ? resumo.publicacoes : 0} />
            </div>
          </div>
        </form>

        <UltimasPublicacoes />
      </PageShell>
    </>
  );
}
