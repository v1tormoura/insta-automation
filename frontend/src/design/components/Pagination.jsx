import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button';
import Select from './Select';

/**
 * Pagination — anterior/próxima + "página X de Y", com seletor de
 * quantidade por página opcional. Existia copiado (com o mesmo par de
 * setas e o mesmo cálculo de limite) em pelo menos três telas — Legends,
 * Posts, Accounts —, cada uma com a própria classe CSS local pro "mostrar
 * N por página".
 *
 * `totalPages` mínimo de 1: uma lista vazia ainda mostra "página 1 de 1" em
 * vez de "de 0", que leria como lista quebrada.
 */
export default function Pagination({
  page, totalPages, onPageChange, pageSize, onPageSizeChange, pageSizeOptions,
}) {
  const total = Math.max(1, totalPages);
  const atual = Math.min(Math.max(1, page), total);

  return (
    <div className="mf-pagination" role="group" aria-label="Paginação">
      <Button variant="ghost" size="sm" icon aria-label="Página anterior"
        disabled={atual <= 1} onClick={() => onPageChange(atual - 1)}>
        <ChevronLeft size={14} />
      </Button>
      <span className="mf-pagination__contador">Página {atual} de {total}</span>
      <Button variant="ghost" size="sm" icon aria-label="Próxima página"
        disabled={atual >= total} onClick={() => onPageChange(atual + 1)}>
        <ChevronRight size={14} />
      </Button>

      {pageSizeOptions?.length > 0 && (
        <label className="mf-pagination__porpagina">
          Mostrar
          <Select
            value={String(pageSize)}
            onValueChange={v => onPageSizeChange(Number(v))}
            options={pageSizeOptions.map(n => ({ value: String(n), label: String(n) }))}
            aria-label="Itens por página"
          />
        </label>
      )}
    </div>
  );
}
