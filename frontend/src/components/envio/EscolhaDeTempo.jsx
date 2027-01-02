import { useState } from 'react';
import { Select } from '../../design/components';
import { MINUTOS_DA_UNIDADE, rotuloDeMinutos, separarMinutos } from '../../services/planoDeEnvio';
import Fichas from './Fichas';

const UNIDADES = { min: 'minutos', h: 'horas', d: 'dias' };

/** Número + unidade. Trocar a unidade muda o tempo de verdade (3 min → 3 h). */
function TempoLivre({ minutos, onChange, rotulo, maximo }) {
  const inicial = separarMinutos(minutos);
  const [unidade, setUnidade] = useState(inicial.unidade);
  const [texto, setTexto] = useState(String(inicial.valor));

  const aplicar = (t, u) => {
    const n = Number(t.replace(',', '.'));
    if (n > 0) onChange(Math.min(maximo, Math.max(1, Math.round(n * MINUTOS_DA_UNIDADE[u]))));
  };
  // Campo vazio ou acima do limite volta a mostrar o que está valendo.
  const arrumar = () => {
    const certo = Math.round((minutos / MINUTOS_DA_UNIDADE[unidade]) * 100) / 100;
    if (Number(texto.replace(',', '.')) !== certo) setTexto(String(certo));
  };

  return (
    <div className="tempo-livre">
      <input className="inp sem-setas" type="text" inputMode="decimal" aria-label={rotulo} value={texto} onBlur={arrumar}
        onChange={e => { const t = e.target.value.replace(/[^\d.,]/g, ''); setTexto(t); aplicar(t, unidade); }} />
      <Select aria-label={`Unidade: ${rotulo}`} value={unidade} onValueChange={u => { setUnidade(u); aplicar(texto, u); }}
        options={Object.entries(UNIDADES).filter(([u]) => MINUTOS_DA_UNIDADE[u] <= maximo).map(([value, label]) => ({ value, label }))} />
    </div>
  );
}

/**
 * Um tempo em um toque, com "Outro" para quem quer um número diferente.
 * `valor` 0 é a opção `nenhum` ("Sem intervalo", "Juntas").
 */
export default function EscolhaDeTempo({ rotulo, nenhum, opcoes, valor, onChange, maximo = 43200 }) {
  const [livre, setLivre] = useState(false);
  const aberto = valor > 0 && (livre || !opcoes.includes(valor));
  return (
    <>
      <Fichas rotulo={rotulo} valor={aberto ? 'outro' : valor}
        opcoes={[{ id: 0, rotulo: nenhum }, ...opcoes.map(m => ({ id: m, rotulo: rotuloDeMinutos(m) })), { id: 'outro', rotulo: 'Outro' }]}
        onChange={v => {
          setLivre(v === 'outro');
          onChange(v === 'outro' ? valor || opcoes[0] : v);
        }} />
      {aberto && <TempoLivre minutos={valor} onChange={onChange} rotulo={rotulo} maximo={maximo} />}
    </>
  );
}
