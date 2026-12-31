import { Search, X } from 'lucide-react';
import { Button, Pagination, Select } from '../../design/components';
import { plural } from '../../utils/fila';

const FORMATOS = [
  { value: 'todos', label: 'Todos os formatos' },
  { value: 'reel', label: 'Reels' },
  { value: 'post', label: 'Posts' },
  { value: 'story', label: 'Stories' },
];

/** Busca, formato e limpar filtros; as ações da tela entram à direita. */
export function Barra({ consulta, dica, filtrando, children }) {
  const { texto, setTexto, filtros, mudarFiltro, limparFiltros } = consulta;
  return (
    <div className="fila-barra">
      <div className="fila-busca">
        <Search size={15} aria-hidden="true" />
        <input type="search" className="inp" value={texto} onChange={e => setTexto(e.target.value)} placeholder={dica} aria-label={dica} />
      </div>
      <Select value={filtros.formato} onValueChange={formato => mudarFiltro({ formato })} options={FORMATOS} aria-label="Formato" />
      {filtrando && <Button variant="ghost" onClick={() => limparFiltros()}><X size={14} /> Limpar filtros</Button>}
      <span className="fila-barra__espaco" />
      {children}
    </div>
  );
}

export function Rodape({ consulta, nomes }) {
  const { paginacao: p, porPagina, irPara, mudarPorPagina } = consulta;
  if (!p?.total) return null;
  return (
    <div className="fila-rodape">
      <span>{p.de}–{p.ate} de {plural(p.total, ...nomes)}</span>
      <Pagination page={p.pagina} totalPages={p.paginas} onPageChange={irPara}
        pageSize={porPagina} pageSizeOptions={[10, 25, 50]} onPageSizeChange={mudarPorPagina} />
    </div>
  );
}
