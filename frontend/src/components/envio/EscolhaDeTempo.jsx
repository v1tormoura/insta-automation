import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Select } from '../../design/components';
import { MINUTOS_DA_UNIDADE, rotuloDeMinutos, separarMinutos } from '../../services/planoDeEnvio';

const UNIDADES = { min: 'minutos', h: 'horas', d: 'dias' };

/** Número + unidade. Trocar a unidade muda o tempo de verdade (3 min → 3 h). */
function TempoLivre({ minutos, onChange, rotulo, maximo, focar, aoTirar }) {
  const campo = useRef(null);
  const inicial = separarMinutos(minutos);
  const [unidade, setUnidade] = useState(inicial.unidade);
  const [texto, setTexto] = useState(String(inicial.valor));

  useEffect(() => {
    if (!focar) return;
    campo.current?.focus({ preventScroll: true });
    campo.current?.select();
  }, [focar]);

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
      <input ref={campo} className="inp sem-setas" type="text" inputMode="decimal" aria-label={rotulo} value={texto} onBlur={arrumar}
        onChange={e => { const t = e.target.value.replace(/[^\d.,]/g, ''); setTexto(t); aplicar(t, unidade); }} />
      <Select aria-label={`Unidade: ${rotulo}`} value={unidade} onValueChange={u => { setUnidade(u); aplicar(texto, u); }}
        options={Object.entries(UNIDADES).filter(([u]) => MINUTOS_DA_UNIDADE[u] <= maximo).map(([value, label]) => ({ value, label }))} />
      <button type="button" onClick={aoTirar} aria-label={`Tirar: ${rotulo}`} title="Tirar"><X size={14} aria-hidden="true" /></button>
    </div>
  );
}

/**
 * Um tempo da lista ou, em "Outro tempo", um número qualquer no mesmo lugar:
 * a linha não muda de altura, então nada na tela sai de onde estava.
 * `valor` 0 é a opção `nenhum` ("Sem intervalo", "Todas juntas").
 */
export default function EscolhaDeTempo({ rotulo, nenhum, opcoes, valor, onChange, maximo = 43200 }) {
  const [livre, setLivre] = useState(false);
  if (valor > 0 && (livre || !opcoes.includes(valor))) {
    return <TempoLivre minutos={valor} onChange={onChange} rotulo={rotulo} maximo={maximo} focar={livre} aoTirar={() => { setLivre(false); onChange(0); }} />;
  }
  return (
    <Select aria-label={rotulo} value={String(valor)}
      options={[{ value: '0', label: nenhum }, ...opcoes.map(m => ({ value: String(m), label: rotuloDeMinutos(m) })), { value: 'outro', label: 'Outro tempo…' }]}
      onValueChange={v => {
        setLivre(v === 'outro');
        onChange(v === 'outro' ? valor || opcoes[0] : Number(v));
      }} />
  );
}
