import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Search } from 'lucide-react';
import { Button } from '../design/components';
import { SEM_GRUPO, TODAS, contasDoGrupo, gruposDaSelecao, publicouHoje } from '../services/gruposDeContas';
import { horaDe, plural } from '../utils/fila';
import ChipDeCota from './ChipDeCota';
import { AbasDeGrupos } from './contas/BarraDeGrupos';
import { MarcaDoGrupo, SeloDeHoje } from './contas/SinaisDaConta';
import './contas/contas.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const SAUDE = {
  ativa: 'var(--mf-success-500)', restrita: 'var(--mf-warning-500)', conta_pessoal: 'var(--mf-warning-500)',
  banida: 'var(--mf-danger-500)', token_invalido: 'var(--mf-danger-500)',
};

const fotoDe = conta => {
  if (!conta.avatar) return null;
  return conta.avatar.startsWith('http') ? `${API}/image-proxy?url=${encodeURIComponent(conta.avatar)}` : `${API}${conta.avatar}`;
};

const FILTROS = [
  { id: 'todas', rotulo: 'Todas', passa: () => true },
  { id: 'faltam', rotulo: 'Faltam hoje', passa: c => !publicouHoje(c), vazio: 'Todas já publicaram hoje.' },
  { id: 'ativas', rotulo: 'Ativas', passa: c => c.healthStatus === 'ativa', vazio: 'Nenhuma conta ativa aqui. Reconecte em Contas.' },
  { id: 'conectadas', rotulo: 'Conectadas', passa: c => c.hasApiToken, vazio: 'Nenhuma conta conectada aqui. Reconecte em Contas.' },
];

const arrobas = (contas, texto = c => `@${c.username}`) => contas.slice(0, 3).map(texto).join(', ') + (contas.length > 3 ? ` e mais ${contas.length - 3}` : '');

function Foto({ conta }) {
  const [semFoto, setSemFoto] = useState(false);
  const src = fotoDe(conta);
  return (
    <span className="seletor-conta__foto">
      {src && !semFoto ? <img src={src} alt="" onError={() => setSemFoto(true)} /> : <span>{(conta.username || '?').slice(0, 2).toUpperCase()}</span>}
      <i style={{ '--saude': SAUDE[conta.healthStatus] || 'var(--mf-text-3)' }} />
    </span>
  );
}

/**
 * O seletor de contas de Postar, Stories e Top Posts.
 *
 * @param {object[]} accounts  contas da API (com `grupoId` e `hoje`)
 * @param {object[]} [grupos]  os grupos da pessoa; sem eles as abas não aparecem
 * @param {string[]} selected  ids escolhidos
 * @param {func}     onChange  (ids) => void
 * @param {object}   [cotas]   accountId → cota da API (services/useCotas.js)
 */
export default function AccountPicker({ accounts = [], grupos = [], selected = [], onChange, cotas = {} }) {
  const [busca, setBusca] = useState('');
  const [grupoAberto, setGrupo] = useState(TODAS);
  const [filtro, setFiltro] = useState('todas');

  // O grupo aberto pode ter sido apagado em outra tela.
  const grupo = grupoAberto === SEM_GRUPO || grupos.some(g => g.id === grupoAberto) ? grupoAberto : TODAS;
  const regra = FILTROS.find(f => f.id === filtro);
  const q = busca.trim().replace(/^@/, '').toLowerCase();
  const visiveis = contasDoGrupo(accounts, grupo).filter(c => regra.passa(c) && (!q || c.username?.toLowerCase().includes(q)));

  const escolhidas = useMemo(() => new Set(selected.map(String)), [selected]);
  const naTela = new Set(visiveis.map(c => String(c.id)));
  const todasMarcadas = visiveis.length > 0 && visiveis.every(c => escolhidas.has(String(c.id)));
  const nomeDoGrupo = id => grupos.find(g => g.id === id);

  const marcadas = accounts.filter(c => escolhidas.has(String(c.id)));
  const fora = marcadas.filter(c => !naTela.has(String(c.id)));
  const repetidas = marcadas.filter(publicouHoje);
  const misturados = gruposDaSelecao(selected, accounts, grupos);

  const tirar = contas => { const ids = new Set(contas.map(c => String(c.id))); onChange(selected.filter(id => !ids.has(String(id)))); };
  const alternar = id => onChange(escolhidas.has(id) ? selected.filter(x => String(x) !== id) : [...selected, id]);
  const alternarVisiveis = () => (todasMarcadas ? tirar(visiveis) : onChange([...new Set([...selected.map(String), ...naTela])]));

  const vazio = !accounts.length
    ? <>Nenhuma conta cadastrada.<br />Conecte uma conta em <strong>Contas</strong> antes de publicar.</>
    : q ? 'Nenhuma conta com esse @.' : regra.vazio || 'Nenhuma conta neste grupo.';

  return (
    <div className="seletor">
      <div className="seletor__topo">
        <div className="seletor__busca">
          <Search size={13} aria-hidden="true" />
          <input type="text" placeholder="Buscar @conta..." aria-label="Buscar conta" value={busca} onChange={e => setBusca(e.target.value)} />
        </div>
        <Button size="sm" onClick={alternarVisiveis} disabled={!visiveis.length}>
          {todasMarcadas ? 'Desmarcar' : 'Selecionar'} {visiveis.length < accounts.length ? visiveis.length : 'todas'}
        </Button>
      </div>

      {grupos.length > 0 && <AbasDeGrupos contas={accounts} grupos={grupos} ativo={grupo} aoTrocar={setGrupo} />}

      <div className="seletor__filtros" role="group" aria-label="Filtrar contas">
        {FILTROS.map(f => <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>{f.rotulo}</button>)}
        <span><strong>{selected.length}</strong> sel.</span>
      </div>

      <div className="seletor__grade">
        {!visiveis.length && <div className="seletor__vazio">{vazio}</div>}
        {visiveis.map(conta => {
          const id = String(conta.id);
          const marcada = escolhidas.has(id);
          const doGrupo = nomeDoGrupo(conta.grupoId);
          return (
            <button key={id} type="button" className="seletor-conta" aria-pressed={marcada} onClick={() => alternar(id)}>
              {marcada && <span className="seletor-conta__marca"><Check size={10} strokeWidth={4} aria-hidden="true" /></span>}
              <Foto conta={conta} />
              <span className="seletor-conta__arroba mf-trunc">@{conta.username}</span>
              {doGrupo && grupo === TODAS && <MarcaDoGrupo grupo={doGrupo} />}
              <SeloDeHoje conta={conta} curto />
              {cotas[id] && <ChipDeCota cota={cotas[id]} compacto />}
            </button>
          );
        })}
      </div>

      {misturados.length > 1 && (
        <div className="seletor__aviso" role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          <div>Contas de {misturados.length} grupos: {misturados.map(g => <MarcaDoGrupo key={g.id} grupo={g}>{g.nome} ({g.contas.length})</MarcaDoGrupo>)}</div>
          {grupo !== TODAS && fora.length > 0 && fora.length < marcadas.length && <button type="button" onClick={() => tirar(fora)}>Deixar só este</button>}
        </div>
      )}
      {misturados.length <= 1 && fora.length > 0 && (
        <div className="seletor__aviso" role="status" style={{ '--c': 'var(--mf-info-500)' }}>
          <AlertTriangle size={13} aria-hidden="true" />
          <div>Também {fora.length === 1 ? 'está escolhida' : 'estão escolhidas'}, fora deste filtro: {arrobas(fora)}</div>
          <button type="button" onClick={() => tirar(fora)}>Tirar</button>
        </div>
      )}
      {repetidas.length > 0 && (
        <div className="seletor__aviso" role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          <div>{plural(repetidas.length, 'escolhida já publicou', 'escolhidas já publicaram')} hoje: {arrobas(repetidas, c => `@${c.username} ${horaDe(c.hoje.ultima)}`.trim())}</div>
          <button type="button" onClick={() => tirar(repetidas)}>Tirar</button>
        </div>
      )}
    </div>
  );
}
