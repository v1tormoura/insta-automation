/**
 * Configurações de envio — as funções do "Quando e para quem" do Nexora
 * antigo (compose: ScheduleSection, DistributionPanel, PackagesPanel,
 * PlanSummary), no modelo de rodadas deste painel:
 *
 *   1. Identificação      nome e etiqueta do envio
 *   2. Quando começar     agora · data e hora (com atalhos) · em sequência
 *                         (depois do último envio dessas contas) · daqui X horas
 *   3. Ritmo              intervalo entre posts (min/h/dias, ou sem intervalo),
 *                         intervalo entre contas e posts por rodada
 *   4. Intervalos salvos  um toque para usar; o ativo já vem escolhido
 *   5. Distribuição       todas recebem todos · rodízio · em blocos · dividir
 *                         (teste) · fila deslocada · personalizada (mídia a mídia)
 *                         e a ordem de envio (na ordem da lista ou embaralhar)
 *   6. Total do envio     o plano exato: publicações, rodadas, começa/termina,
 *                         pico por conta em 24 h e os avisos de limite
 */

import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, Check, ChevronLeft, ChevronRight, Clock, Layers, ListOrdered, Pencil, Plus, Save, Send,
  Shuffle, SlidersHorizontal, Tag, Timer, Trash2, Users, Zap, AlertTriangle, Ban, Hourglass, Star,
} from 'lucide-react';
import api from '../../services/api';
import {
  DISTRIBUICOES, MINUTOS_DA_UNIDADE, atalhosDeHorario, contasDeCadaMidia, plano, rotuloDeMinutos,
  semearPersonalizada, separarMinutos,
} from '../../services/planoDeEnvio';

const cor = 'var(--mf-primary-500)';
const tinta = (c, p) => `color-mix(in oklch, ${c} ${p}%, transparent)`;
const dataCurta = d => d.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace('.', '');
const paraCampoLocal = d => {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
function relativo(d) {
  const min = Math.round((d.getTime() - Date.now()) / 60000);
  if (min <= 1) return 'agora';
  if (min < 60) return `em ${min} min`;
  if (min < 1440) return `em ${rotuloDeMinutos(min)}`;
  return `em ${Math.round(min / 1440)} dia(s)`;
}

/* ── Peças ──────────────────────────────────────────────────────────────── */

function Secao({ n, titulo, sub, icone: Icone, extra, children }) {
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
        <span style={{ width: 22, height: 22, borderRadius: 7, flexShrink: 0, display: 'grid', placeItems: 'center',
          fontSize: 11, fontWeight: 800, color: cor, background: tinta(cor, 14), border: `1px solid ${tinta(cor, 35)}` }}>{n}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--mf-t-xs)', fontWeight: 800, letterSpacing: '.07em', textTransform: 'uppercase', color: 'var(--mf-text-2)' }}>
            {Icone && <Icone size={13} style={{ color: cor }} />}{titulo}
          </div>
          {sub && <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginTop: 1 }}>{sub}</div>}
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

function Ajuda({ children, tom }) {
  const c = tom === 'erro' ? 'var(--mf-danger-500)' : tom === 'aviso' ? 'var(--mf-warning-500)' : 'var(--mf-text-3)';
  return <div style={{ fontSize: 'var(--mf-t-micro)', color: c, lineHeight: 1.5, fontWeight: tom ? 600 : 400 }}>{children}</div>;
}

/** Escolhas em pílulas (quebra linha; nunca estoura a coluna). */
function Pilulas({ opcoes, valor, onChange, rotulo }) {
  return (
    <div role="radiogroup" aria-label={rotulo} style={{ display: 'flex', flexWrap: 'wrap', gap: 5, padding: 4, borderRadius: 'var(--mf-r-md)', background: 'var(--mf-surface-2)', border: '1px solid var(--mf-border)' }}>
      {opcoes.map(o => {
        const ativo = o.id === valor;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={ativo} onClick={() => onChange(o.id)}
            style={{ flex: '1 1 auto', minHeight: 30, padding: '0 10px', borderRadius: 'var(--mf-r-sm)', cursor: 'pointer',
              fontSize: 'var(--mf-t-xs)', fontWeight: 700, whiteSpace: 'nowrap', border: '1px solid transparent',
              background: ativo ? tinta(cor, 16) : 'transparent', color: ativo ? 'var(--mf-text)' : 'var(--mf-text-3)',
              borderColor: ativo ? tinta(cor, 50) : 'transparent', transition: 'all var(--mf-fast) var(--mf-ease-out)' }}>
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}

function CartaoEscolha({ ativo, onClick, icone: Icone, titulo, sub }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={ativo}
      style={{ position: 'relative', textAlign: 'left', minWidth: 0, padding: '10px 11px', borderRadius: 'var(--mf-r-md)', cursor: 'pointer',
        display: 'flex', gap: 9, alignItems: 'flex-start',
        background: ativo ? `linear-gradient(135deg, ${tinta(cor, 14)}, var(--mf-surface-1))` : 'var(--mf-surface-2)',
        border: `1px solid ${ativo ? tinta(cor, 55) : 'var(--mf-border)'}`,
        boxShadow: ativo ? `0 0 18px -8px ${tinta(cor, 70)}` : 'none', transition: 'all var(--mf-fast) var(--mf-ease-out)' }}>
      <span style={{ width: 26, height: 26, borderRadius: 8, flexShrink: 0, display: 'grid', placeItems: 'center',
        background: ativo ? tinta(cor, 20) : 'var(--mf-surface-3)', color: ativo ? cor : 'var(--mf-text-3)' }}><Icone size={14} /></span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 'var(--mf-t-sm)', fontWeight: 750, color: 'var(--mf-text)', lineHeight: 1.25 }}>{titulo}</span>
        <span style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginTop: 2, lineHeight: 1.35 }}>{sub}</span>
      </span>
      {ativo && <Check size={13} style={{ position: 'absolute', top: 8, right: 8, color: cor }} />}
    </button>
  );
}

function Interruptor({ ligado, onChange, rotulo }) {
  return (
    <button type="button" role="switch" aria-checked={ligado} aria-label={rotulo} onClick={() => onChange(!ligado)}
      style={{ width: 38, height: 22, borderRadius: 11, flexShrink: 0, cursor: 'pointer', position: 'relative', padding: 0,
        background: ligado ? cor : 'var(--mf-surface-3)', border: `1px solid ${ligado ? tinta(cor, 60) : 'var(--mf-border)'}`, transition: 'background var(--mf-fast)' }}>
      <span style={{ position: 'absolute', top: 2, left: ligado ? 18 : 2, width: 16, height: 16, borderRadius: '50%', background: 'white', transition: 'left var(--mf-fast) var(--mf-ease-out)' }} />
    </button>
  );
}

const chip = ativo => ({
  height: 28, padding: '0 10px', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', borderRadius: 'var(--mf-r-full)', cursor: 'pointer', fontSize: 'var(--mf-t-micro)', fontWeight: 700,
  background: ativo ? tinta(cor, 14) : 'transparent', color: ativo ? 'var(--mf-text)' : 'var(--mf-text-3)',
  border: `1px solid ${ativo ? tinta(cor, 55) : 'var(--mf-border)'}`,
});

/* ── Intervalos salvos ─────────────────────────────────────────────────── */

function IntervalosSalvos({ intervaloMin, entreContasMin, postsNoEnvio, onUsar, selecionado }) {
  const [lista, setLista] = useState([]);
  const [gerenciar, setGerenciar] = useState(false);
  const [editando, setEditando] = useState(null); // null | 'novo' | objeto
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState('');

  const carregar = () => api.get('/posts/intervalos').then(({ data }) => setLista(Array.isArray(data) ? data : [])).catch(() => {});
  useEffect(() => { carregar(); }, []);

  const salvar = async () => {
    setErro('');
    const base = editando === 'novo' ? { intervalMinutes: intervaloMin, intervaloEntreContas: entreContasMin, postsCount: postsNoEnvio > 1 ? postsNoEnvio : null } : editando;
    try {
      const corpo = { nome, intervalMinutes: base.intervalMinutes, intervaloEntreContas: base.intervaloEntreContas, postsCount: base.postsCount };
      const { data } = editando === 'novo' ? await api.post('/posts/intervalos', corpo) : await api.put(`/posts/intervalos/${editando.id}`, corpo);
      setEditando(null); setNome('');
      await carregar();
      if (data?.id) onUsar(data);
    } catch (e) {
      setErro(e?.response?.data?.error || 'Não consegui salvar');
    }
  };
  const ativar = async (it, ativo) => { await api.patch(`/posts/intervalos/${it.id}/ativo`, { ativo }).catch(() => {}); carregar(); };
  const apagar = async it => { await api.delete(`/posts/intervalos/${it.id}`).catch(() => {}); carregar(); };

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {lista.length ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 6 }}>
          {lista.map(it => {
            const ativo = selecionado === it.id;
            return (
              <div key={it.id} style={{ position: 'relative' }}>
                <button type="button" onClick={() => onUsar(it)} aria-pressed={ativo}
                  style={{ width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: 'var(--mf-r-md)', cursor: 'pointer',
                    background: ativo ? tinta(cor, 12) : 'var(--mf-surface-2)', border: `1px solid ${ativo ? tinta(cor, 55) : 'var(--mf-border)'}`,
                    boxShadow: ativo ? `0 0 16px -8px ${tinta(cor, 70)}` : 'none' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 'var(--mf-t-sm)', fontWeight: 750, color: 'var(--mf-text)', paddingRight: gerenciar ? 44 : 0 }}>
                    {it.ativo && <Star size={11} fill="currentColor" style={{ color: 'var(--mf-warning-500)', flexShrink: 0 }} />}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.nome}</span>
                  </span>
                  <span style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginTop: 2 }}>
                    {it.postsCount ? `${it.postsCount} posts · ` : ''}a cada {rotuloDeMinutos(it.intervalMinutes)}{it.intervaloEntreContas ? ` · ${it.intervaloEntreContas} min entre contas` : ''}
                  </span>
                </button>
                {gerenciar && (
                  <span style={{ position: 'absolute', top: 5, right: 5, display: 'flex', gap: 2 }}>
                    <button type="button" title={it.ativo ? 'Deixar de vir escolhido' : 'Vir escolhido sempre'} aria-label="Padrão" onClick={() => ativar(it, !it.ativo)}
                      style={{ width: 22, height: 22, borderRadius: 6, border: 'none', cursor: 'pointer', background: 'var(--mf-surface-3)', color: it.ativo ? 'var(--mf-warning-500)' : 'var(--mf-text-3)', display: 'grid', placeItems: 'center' }}>
                      <Star size={11} fill={it.ativo ? 'currentColor' : 'none'} />
                    </button>
                    <button type="button" title="Editar" aria-label="Editar" onClick={() => { setEditando(it); setNome(it.nome); }}
                      style={{ width: 22, height: 22, borderRadius: 6, border: 'none', cursor: 'pointer', background: 'var(--mf-surface-3)', color: 'var(--mf-text-3)', display: 'grid', placeItems: 'center' }}>
                      <Pencil size={11} />
                    </button>
                    <button type="button" title="Apagar" aria-label="Apagar" onClick={() => apagar(it)}
                      style={{ width: 22, height: 22, borderRadius: 6, border: 'none', cursor: 'pointer', background: 'var(--mf-surface-3)', color: 'var(--mf-danger-500)', display: 'grid', placeItems: 'center' }}>
                      <Trash2 size={11} />
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <Ajuda>Salve os intervalos que você usa sempre (ex.: “Semana: a cada 30 min”) e use com um toque. O marcado com ⭐ já vem escolhido.</Ajuda>
      )}

      {editando ? (
        <div style={{ display: 'grid', gap: 6, padding: 10, borderRadius: 'var(--mf-r-md)', border: `1px dashed ${tinta(cor, 45)}`, background: tinta(cor, 5) }}>
          <input className="inp" autoFocus value={nome} maxLength={60} onChange={e => setNome(e.target.value)}
            placeholder="Nome (ex.: Semana, Rápido, Lançamento)" style={{ height: 36 }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); salvar(); } }} />
          <Ajuda>{editando === 'novo'
            ? `Guarda: a cada ${rotuloDeMinutos(intervaloMin)}${entreContasMin ? `, ${entreContasMin} min entre contas` : ''}${postsNoEnvio > 1 ? `, ${postsNoEnvio} posts` : ''}.`
            : `Renomear “${editando.nome}”. Para mudar o tempo, ajuste acima e salve como novo.`}</Ajuda>
          {erro && <Ajuda tom="erro">{erro}</Ajuda>}
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditando(null); setErro(''); }}>Cancelar</button>
            <button type="button" className="btn btn-sm" disabled={!nome.trim()} onClick={salvar}
              style={{ background: cor, color: 'white', border: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}><Save size={12} /> Salvar</button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" style={chip(false)} onClick={() => { setEditando('novo'); setNome(''); }}><Plus size={11} /> Salvar este intervalo</button>
          {lista.length > 0 && <button type="button" style={chip(gerenciar)} onClick={() => setGerenciar(g => !g)}>{gerenciar ? 'Concluir' : 'Gerenciar'}</button>}
        </div>
      )}
    </div>
  );
}

/* ── Distribuição personalizada (mídia a mídia) ────────────────────────── */

const PAGINA = 30;

function EditorPersonalizado({ itens, contas, personalizadas, onChange }) {
  const [pagina, setPagina] = useState(0);
  const ids = contas.map(c => String(c.id));
  const resolvidas = contasDeCadaMidia(itens, ids, 'personalizada', personalizadas);
  const contagem = new Map(ids.map(id => [id, resolvidas.filter(l => l.includes(id)).length]));
  const paginas = Math.max(1, Math.ceil(itens.length / PAGINA));
  const atual = Math.min(pagina, paginas - 1);
  const definir = (key, lista) => onChange({ ...personalizadas, [key]: lista });
  const alternar = (i, id) => {
    const l = resolvidas[i];
    definir(itens[i].key, l.includes(id) ? l.filter(x => x !== id) : [...l, id]);
  };
  const coluna = id => {
    const emTodas = resolvidas.every(l => l.includes(id));
    const novo = { ...personalizadas };
    itens.forEach((it, i) => {
      const l = resolvidas[i];
      novo[it.key] = emTodas ? l.filter(x => x !== id) : l.includes(id) ? l : [...l, id];
    });
    onChange(novo);
  };
  const semConta = resolvidas.filter(l => !l.length).length;
  return (
    <div style={{ display: 'grid', gap: 8 }} data-testid="distribuicao-personalizada">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)' }}>Começar de:</span>
        {['todas', 'rodizio', 'blocos'].map(m => (
          <button key={m} type="button" style={chip(false)} onClick={() => onChange(semearPersonalizada(itens, ids, m))}>
            {DISTRIBUICOES.find(x => x.id === m).rotulo}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }} aria-label="Contas (toque para pôr ou tirar de todas as mídias)">
        {contas.map(c => (
          <button key={c.id} type="button" onClick={() => coluna(String(c.id))} title="Pôr ou tirar esta conta de todas as mídias"
            style={{ ...chip(false), height: 24, fontSize: 11 }}>
            @{c.username} <strong style={{ color: cor, fontFamily: 'var(--mf-mono)' }}>{contagem.get(String(c.id)) || 0}</strong>
          </button>
        ))}
      </div>
      <div style={{ border: '1px solid var(--mf-border)', borderRadius: 'var(--mf-r-md)', overflow: 'hidden' }}>
        {itens.slice(atual * PAGINA, atual * PAGINA + PAGINA).map((it, j) => {
          const i = atual * PAGINA + j;
          const l = resolvidas[i];
          return (
            <div key={it.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '7px 9px', borderTop: j ? '1px solid var(--mf-border-subtle)' : 'none',
              background: l.length ? 'transparent' : tinta('var(--mf-danger-500)', 7) }}>
              <span style={{ width: 22, textAlign: 'right', fontFamily: 'var(--mf-mono)', fontSize: 10, color: 'var(--mf-text-3)', paddingTop: 3 }}>{i + 1}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 'var(--mf-t-micro)', fontWeight: 650, color: 'var(--mf-text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={it.rotulo}>{it.rotulo}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>
                  {contas.map(c => {
                    const on = l.includes(String(c.id));
                    return (
                      <button key={c.id} type="button" aria-pressed={on} onClick={() => alternar(i, String(c.id))}
                        aria-label={`Mídia ${i + 1} em @${c.username}`}
                        style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '1px 6px', borderRadius: 5, cursor: 'pointer', fontSize: 10.5, fontWeight: 650,
                          border: 'none', background: on ? tinta(cor, 16) : 'var(--mf-surface-3)', color: on ? cor : 'var(--mf-text-3)', textDecoration: on ? 'none' : 'line-through' }}>
                        @{c.username}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)' }}>
        <span>{itens.length} mídias{semConta ? <strong style={{ color: 'var(--mf-danger-500)' }}> · {semConta} sem conta (ficam de fora)</strong> : null}</span>
        {paginas > 1 && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="btn btn-ghost btn-sm" disabled={atual === 0} onClick={() => setPagina(atual - 1)} aria-label="Página anterior"><ChevronLeft size={13} /></button>
            {atual + 1}/{paginas}
            <button type="button" className="btn btn-ghost btn-sm" disabled={atual >= paginas - 1} onClick={() => setPagina(atual + 1)} aria-label="Próxima página"><ChevronRight size={13} /></button>
          </span>
        )}
      </div>
    </div>
  );
}

/* ── O cartão inteiro ──────────────────────────────────────────────────── */

const INICIOS = [
  { id: 'agora', titulo: 'Agora', sub: 'Publica assim que possível', icone: Zap },
  { id: 'escolher', titulo: 'Data e hora', sub: 'Escolha quando começar', icone: CalendarClock },
  { id: 'sequencia', titulo: 'Em sequência', sub: 'Depois do último envio dessas contas', icone: ListOrdered },
  { id: 'emHoras', titulo: 'Daqui X horas', sub: 'Contado a partir do envio', icone: Hourglass },
];
const HORAS_DEPOIS = [2, 3, 4, 5, 6, 8, 10, 12, 18, 24, 36, 48];

export default function ConfiguracoesDeEnvio(p) {
  const {
    nome, onNome, etiqueta, onEtiqueta,
    inicioModo, onInicioModo, agendadoEm, onAgendadoEm, horasDepois, onHorasDepois, inicioCalculado, fimDaFila,
    intervaloMin, onIntervaloMin, intervaloLigado, onIntervaloLigado,
    entreContasMin, onEntreContasMin, porRodada, onPorRodada,
    distribuicao, onDistribuicao, personalizadas, onPersonalizadas, aleatoria, onAleatoria, loop,
    itens, contas, limiteDaCota, intervaloSalvoId, onIntervaloSalvo,
  } = p;

  const [unidade, setUnidade] = useState(() => separarMinutos(intervaloMin).unidade);
  const fator = MINUTOS_DA_UNIDADE[unidade];
  const valorNaUnidade = Math.max(1, Math.round((intervaloMin / fator) * 100) / 100);
  const ids = contas.map(c => String(c.id));
  const distribuicaoVale = ids.length > 1 && itens.length > 0;
  const modo = distribuicaoVale ? distribuicao : 'todas';
  const chaveDasContas = ids.join(',');
  const contasPorMidia = useMemo(() => contasDeCadaMidia(itens, chaveDasContas ? chaveDasContas.split(',') : [], modo, personalizadas), [itens, chaveDasContas, modo, personalizadas]);
  const resumo = plano({
    midias: itens.length, contas: ids, contasPorMidia, porRodada, intervaloMin: intervaloLigado ? intervaloMin : 1,
    entreContasMin, inicio: inicioCalculado, loop,
  });
  const atalhos = atalhosDeHorario();
  const agendado = inicioModo === 'escolher' && agendadoEm ? new Date(agendadoEm) : null;
  const passou = agendado && agendado.getTime() < Date.now() - 60_000;
  const nomeDe = id => contas.find(c => String(c.id) === id)?.username || '…';

  const problemas = [];
  if (passou) problemas.push('O horário escolhido já passou: escolha um no futuro.');
  if (inicioModo === 'escolher' && !agendadoEm) problemas.push('Escolha a data e a hora de início.');
  if (modo === 'personalizada' && resumo.semConta) problemas.push(`${resumo.semConta} mídia(s) sem conta na distribuição personalizada — ficam de fora do envio.`);
  const avisos = [];
  if (limiteDaCota && resumo.picoPorContaEm24h > limiteDaCota) {
    avisos.push(`Cada conta publicaria até ${resumo.picoPorContaEm24h} em 24 h; a Meta aceita ${limiteDaCota}. Quando a cota enche, o envio espera ela liberar.`);
  }
  if (!intervaloLigado && itens.length > 1) avisos.push('Sem intervalo, as rodadas saem uma logo após a outra (1 min entre elas).');

  const usarIntervalo = it => {
    onIntervaloLigado(true);
    onIntervaloMin(it.intervalMinutes);
    setUnidade(separarMinutos(it.intervalMinutes).unidade);
    if (it.intervaloEntreContas != null) onEntreContasMin(it.intervaloEntreContas);
    onIntervaloSalvo(it.id);
  };
  // O intervalo marcado como padrão (⭐) já vem escolhido, como no Nexora antigo.
  useEffect(() => {
    if (intervaloSalvoId !== undefined) return;
    api.get('/posts/intervalos').then(({ data }) => {
      const padrao = (Array.isArray(data) ? data : []).find(i => i.ativo);
      if (padrao) usarIntervalo(padrao); else onIntervaloSalvo(null);
    }).catch(() => onIntervaloSalvo(null));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ display: 'grid', gap: 'var(--mf-6)' }} data-testid="configuracoes-de-envio">

      <Secao n={1} titulo="Identificação" icone={Tag} sub="Aparece em Jobs, na Fila e nas notificações">
        <input className="inp" value={nome} onChange={e => onNome(e.target.value)} placeholder="Nome do envio (ex.: Reels da semana)" style={{ height: 40 }} />
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
          {['Original', 'Repost', 'Licenciado', 'Teste'].map(s => (
            <button key={s} type="button" aria-pressed={etiqueta === s} onClick={() => onEtiqueta(etiqueta === s ? '' : s)} style={chip(etiqueta === s)}>{s}</button>
          ))}
          <input className="inp" value={etiqueta} onChange={e => onEtiqueta(e.target.value)} maxLength={40}
            placeholder="ou um tema…" aria-label="Etiqueta do conteúdo" style={{ flex: '1 1 110px', height: 28 }} />
        </div>
        <Ajuda>A etiqueta agrupa o envio no Comparativo de conteúdo (Performance).</Ajuda>
      </Secao>

      <Secao n={2} titulo="Quando começar" icone={CalendarClock}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
          {INICIOS.map(i => (
            <CartaoEscolha key={i.id} ativo={inicioModo === i.id} onClick={() => onInicioModo(i.id)} icone={i.icone}
              titulo={i.id === 'emHoras' && inicioModo === 'emHoras' ? `Daqui ${horasDepois} h` : i.titulo} sub={i.sub} />
          ))}
        </div>
        {inicioModo === 'escolher' && (
          <div style={{ display: 'grid', gap: 7 }}>
            <input className="inp" type="datetime-local" aria-label="Data e hora" value={agendadoEm} min={paraCampoLocal(new Date())}
              onChange={e => onAgendadoEm(e.target.value)} style={{ height: 40 }} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }} role="group" aria-label="Atalhos de horário">
              {atalhos.map(([r, d]) => {
                const v = paraCampoLocal(d);
                return <button key={r} type="button" style={chip(agendadoEm === v)} onClick={() => onAgendadoEm(v)}>{r}</button>;
              })}
            </div>
          </div>
        )}
        {inicioModo === 'emHoras' && (
          <select className="inp" aria-label="Daqui quantas horas" value={horasDepois} onChange={e => onHorasDepois(Number(e.target.value))} style={{ height: 40 }}>
            {HORAS_DEPOIS.map(h => <option key={h} value={h}>Daqui {h} horas</option>)}
          </select>
        )}
        <Ajuda tom={passou ? 'erro' : undefined}>
          {inicioModo === 'sequencia'
            ? (!ids.length ? 'Escolha as contas para ver quando a sequência começa.'
              : fimDaFila?.carregando ? 'Procurando o último envio dessas contas…'
                : fimDaFila?.envio ? `Começa ${dataCurta(inicioCalculado)} (${relativo(inicioCalculado)}): ${rotuloDeMinutos(intervaloLigado ? intervaloMin : 1)} depois do fim de “${fimDaFila.envio.nome}”.`
                  : 'Nenhum envio ativo nessas contas: a sequência começa agora.')
            : passou ? 'Esse horário já passou: escolha um no futuro.'
              : inicioCalculado ? `Começa ${dataCurta(inicioCalculado)} (${relativo(inicioCalculado)}) · fuso ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`
                : 'Começa assim que você publicar.'}
        </Ajuda>
      </Secao>

      <Secao n={3} titulo="Ritmo" icone={Clock}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 11px', borderRadius: 'var(--mf-r-md)', background: 'var(--mf-surface-2)', border: '1px solid var(--mf-border)' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 750, color: 'var(--mf-text)' }}>Intervalo entre posts</div>
            <Ajuda>{intervaloLigado ? 'Tempo entre uma rodada e a próxima, em cada conta.' : 'Postar em sequência, sem intervalo (um logo após o outro).'}</Ajuda>
          </div>
          <Interruptor ligado={intervaloLigado} onChange={v => { onIntervaloLigado(v); onIntervaloSalvo(null); }} rotulo="Intervalo entre posts" />
        </div>
        {intervaloLigado && (
          <>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="inp sem-setas" type="number" min={1} inputMode="decimal" aria-label="Intervalo"
                value={valorNaUnidade}
                onChange={e => { onIntervaloMin(Math.min(43200, Math.max(1, Math.round((Number(e.target.value) || 1) * fator)))); onIntervaloSalvo(null); }}
                style={{ flex: 1, height: 40, textAlign: 'center', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }} />
              <select className="inp" aria-label="Unidade do intervalo" value={unidade} style={{ width: 110, height: 40 }}
                onChange={e => setUnidade(e.target.value)}>
                <option value="min">minutos</option><option value="h">horas</option><option value="d">dias</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {[5, 15, 30, 60, 120, 360, 1440].map(m => (
                <button key={m} type="button" style={chip(intervaloMin === m)}
                  onClick={() => { onIntervaloMin(m); setUnidade(separarMinutos(m).unidade); onIntervaloSalvo(null); }}>
                  {rotuloDeMinutos(m)}
                </button>
              ))}
            </div>
          </>
        )}
        {ids.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 11px', borderRadius: 'var(--mf-r-md)', border: '1px solid var(--mf-border)' }}>
            <Users size={15} style={{ color: 'var(--mf-text-3)', flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: 'var(--mf-text)' }}>Intervalo entre contas</div>
              <Ajuda>{entreContasMin > 0 ? `Uma conta a cada ${entreContasMin} min, na ordem escolhida (${ids.length} contas).` : `0 = as ${ids.length} contas publicam juntas.`}</Ajuda>
            </div>
            <input className="inp sem-setas" type="number" min={0} max={1440} inputMode="numeric" aria-label="Intervalo entre contas (minutos)"
              value={entreContasMin} onChange={e => onEntreContasMin(Math.min(1440, Math.max(0, Math.round(Number(e.target.value) || 0))))}
              style={{ width: 64, height: 34, textAlign: 'center', fontWeight: 800 }} />
            <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)' }}>min</span>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 11px', borderRadius: 'var(--mf-r-md)', border: '1px solid var(--mf-border)' }}>
          <Layers size={15} style={{ color: 'var(--mf-text-3)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: 'var(--mf-text)' }}>Posts por rodada</div>
            <Ajuda>Quantas mídias cada conta publica em cada rodada.</Ajuda>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Menos" disabled={porRodada <= 1} onClick={() => onPorRodada(Math.max(1, porRodada - 1))}>−</button>
            <span style={{ minWidth: 26, textAlign: 'center', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{porRodada}</span>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Mais" disabled={porRodada >= Math.max(1, itens.length)} onClick={() => onPorRodada(Math.min(Math.max(1, itens.length), porRodada + 1))}>+</button>
          </div>
        </div>
      </Secao>

      <Secao n={4} titulo="Intervalos salvos" icone={Timer}>
        <IntervalosSalvos intervaloMin={intervaloLigado ? intervaloMin : 1} entreContasMin={entreContasMin} postsNoEnvio={itens.length}
          onUsar={usarIntervalo} selecionado={intervaloSalvoId} />
      </Secao>

      <Secao n={5} titulo="Distribuição entre as contas" icone={Shuffle}
        sub={distribuicaoVale ? `${itens.length} mídia(s) em ${ids.length} contas` : 'Escolha mídias e mais de uma conta'}>
        {distribuicaoVale ? (
          <>
            <Pilulas rotulo="Distribuição entre as contas" opcoes={DISTRIBUICOES} valor={distribuicao} onChange={m => {
              if (m === 'personalizada' && !Object.keys(personalizadas || {}).length) onPersonalizadas(semearPersonalizada(itens, ids, distribuicao === 'deslocado' ? 'todas' : distribuicao));
              onDistribuicao(m);
            }} />
            <Ajuda>{DISTRIBUICOES.find(d => d.id === distribuicao)?.dica}</Ajuda>
            <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', lineHeight: 1.6 }}>
              {ids.slice(0, 8).map((id, i) => (
                <span key={id}>{i > 0 && ' · '}@{nomeDe(id)} <strong style={{ color: 'var(--mf-text)', fontFamily: 'var(--mf-mono)' }}>{resumo.porConta.get(id) || 0}</strong></span>
              ))}
              {ids.length > 8 && ` · +${ids.length - 8} contas`}
            </div>
            {distribuicao === 'personalizada' && (
              <EditorPersonalizado itens={itens} contas={contas} personalizadas={personalizadas || {}} onChange={onPersonalizadas} />
            )}
          </>
        ) : <Ajuda>Com várias contas, dá para dividir as mídias entre elas em vez de todas receberem todas.</Ajuda>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <SlidersHorizontal size={14} style={{ color: 'var(--mf-text-3)' }} />
          <Pilulas rotulo="Ordem de envio" valor={aleatoria ? 'embaralhar' : 'lista'} onChange={v => onAleatoria(v === 'embaralhar')}
            opcoes={[{ id: 'lista', rotulo: 'Na ordem da lista' }, { id: 'embaralhar', rotulo: 'Embaralhar' }]} />
        </div>
      </Secao>

      <Secao n={6} titulo="Total do envio" icone={Send}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }} data-testid="total-do-envio">
          {[
            ['Mídias', itens.length, Layers],
            ['Contas', ids.length, Users],
            ['Publicações', loop ? '∞' : resumo.publicacoes, Send, true],
            ['Rodadas', loop ? '∞' : resumo.rodadas, ListOrdered],
          ].map(([r, v, Icone, destaque]) => (
            <div key={r} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 10px', borderRadius: 'var(--mf-r-md)',
              background: destaque ? tinta(cor, 9) : 'var(--mf-surface-2)', border: `1px solid ${destaque ? tinta(cor, 35) : 'var(--mf-border)'}` }}>
              <span style={{ width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center', background: tinta(cor, 14), color: cor, flexShrink: 0 }}><Icone size={14} /></span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--mf-t-body)', fontWeight: 850, color: 'var(--mf-text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }} data-testid={`total-${r.toLowerCase()}`}>
                  {typeof v === 'number' ? v.toLocaleString('pt-BR') : v}
                </span>
                <span style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)' }}>{r}</span>
              </span>
            </div>
          ))}
        </div>
        {itens.length > 0 && ids.length > 0 && (
          <div style={{ display: 'grid', gap: 3, fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', lineHeight: 1.5 }}>
            <span>Começa <strong style={{ color: 'var(--mf-text-2)' }}>{dataCurta(resumo.comecaEm)}</strong>{resumo.terminaEm ? <> · termina por volta de <strong style={{ color: 'var(--mf-text-2)' }}>{dataCurta(resumo.terminaEm)}</strong> ({rotuloDeMinutos(resumo.duracaoMin)})</> : ' · repete até você parar (loop)'}.</span>
            <span>Cada post em cada conta é uma publicação na Fila, com andamento e resultado próprios.</span>
          </div>
        )}
        {problemas.map(t => (
          <div key={t} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', padding: '7px 9px', borderRadius: 'var(--mf-r-sm)', fontSize: 'var(--mf-t-micro)',
            color: 'var(--mf-danger-500)', background: tinta('var(--mf-danger-500)', 8), border: `1px solid ${tinta('var(--mf-danger-500)', 35)}` }}>
            <Ban size={13} style={{ flexShrink: 0, marginTop: 1 }} /> {t}
          </div>
        ))}
        {avisos.map(t => (
          <div key={t} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', padding: '7px 9px', borderRadius: 'var(--mf-r-sm)', fontSize: 'var(--mf-t-micro)',
            color: 'var(--mf-warning-500)', background: tinta('var(--mf-warning-500)', 8), border: `1px solid ${tinta('var(--mf-warning-500)', 35)}` }}>
            <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} /> {t}
          </div>
        ))}
      </Secao>
    </div>
  );
}
