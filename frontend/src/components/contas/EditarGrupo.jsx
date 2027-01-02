import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, Checkbox, Dialog, TextField } from '../../design/components';
import api from '../../services/api';
import { CORES } from '../../services/gruposDeContas';
import { mensagemDe } from '../fila/useConsulta';
import { MarcaDoGrupo } from './SinaisDaConta';
import './contas.css';

/**
 * Criar ou editar um grupo: nome, cor e as contas dele.
 * Monte com `key` do grupo: os campos nascem do que foi passado.
 * @param {object} [grupo]    sem ele, cria
 * @param {string[]} [marcadas]  contas que já vêm escolhidas ao criar
 */
export default function EditarGrupo({ grupo, grupos, contas, marcadas = [], aoFechar, aoSalvar, aoExcluir }) {
  const [nome, setNome] = useState(grupo?.nome || '');
  const livre = Object.keys(CORES).find(c => !grupos.some(g => g.cor === c));
  const [cor, setCor] = useState(grupo?.cor || livre || 'azul');
  const [dentro, setDentro] = useState(() => new Set(grupo ? contas.filter(c => c.grupoId === grupo.id).map(c => c.id) : marcadas));
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const alternar = id => setDentro(antes => { const d = new Set(antes); if (!d.delete(id)) d.add(id); return d; });
  const q = busca.trim().toLowerCase();
  const visiveis = contas.filter(c => !q || c.username?.toLowerCase().includes(q) || c.name?.toLowerCase().includes(q));

  async function salvar(e) {
    e?.preventDefault();
    setSalvando(true);
    setErro('');
    try {
      const dados = { nome, cor, contas: [...dentro] };
      const { data } = await (grupo ? api.put(`/accounts/grupos/${grupo.id}`, dados) : api.post('/accounts/grupos', dados));
      aoSalvar(data);
    } catch (err) { setErro(mensagemDe(err)); setSalvando(false); }
  }

  return (
    <Dialog open onClose={aoFechar} title={grupo ? 'Editar grupo' : 'Novo grupo'} width={480} footer={<>
      {grupo && <Button variant="danger" onClick={() => aoExcluir(grupo)} style={{ marginRight: 'auto' }}><Trash2 size={14} /> Excluir grupo</Button>}
      <Button variant="ghost" onClick={aoFechar}>Cancelar</Button>
      <Button variant="primary" onClick={salvar} loading={salvando} disabled={!nome.trim()}>{grupo ? 'Salvar' : 'Criar grupo'}</Button>
    </>}>
      <form className="grupo-form" onSubmit={salvar}>
        <TextField label="Nome do grupo" id="grupo-nome" value={nome} onChange={e => setNome(e.target.value)} maxLength={40} placeholder="Ex.: Loja da Ana" error={erro} autoFocus />
        <div>
          <span className="grupo-form__rotulo" id="grupo-cor">Cor</span>
          <div className="grupo-form__cores" role="radiogroup" aria-labelledby="grupo-cor">
            {Object.entries(CORES).map(([chave, valor]) => (
              <button key={chave} type="button" role="radio" aria-checked={cor === chave} aria-label={chave} title={chave} style={{ '--grupo': valor }} onClick={() => setCor(chave)} />
            ))}
          </div>
        </div>
        <div>
          <span className="grupo-form__rotulo">Contas do grupo · {dentro.size}</span>
          {contas.length > 8 && <input type="search" className="inp" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar conta" aria-label="Buscar conta" />}
          <ul className="grupo-form__contas">
            {visiveis.map(c => {
              const outro = c.grupoId !== grupo?.id && grupos.find(g => g.id === c.grupoId);
              return (
                <li key={c.id}>
                  <label>
                    <Checkbox checked={dentro.has(c.id)} onChange={() => alternar(c.id)} />
                    <span className="mf-trunc">@{c.username}</span>
                    {outro && <small>{dentro.has(c.id) ? 'sai de' : 'está em'} <MarcaDoGrupo grupo={outro} /></small>}
                  </label>
                </li>
              );
            })}
            {!visiveis.length && <li className="grupo-form__vazio">Nenhuma conta com esse nome.</li>}
          </ul>
        </div>
      </form>
    </Dialog>
  );
}
