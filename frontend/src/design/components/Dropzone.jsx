import { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import './Dropzone.css';

/**
 * Dropzone — arraste-e-solte + clique para escolher arquivo, num só
 * `<label>` (clicar em qualquer ponto já abre o seletor nativo, sem precisar
 * de um botão separado). Existia reimplementado em pelo menos quatro
 * lugares — Biblioteca de Mídia, Postar, Stories, o seletor de biblioteca —
 * cada um com o próprio estado de "arrastando por cima" e a própria borda
 * tracejada.
 *
 * `busy`/`busyLabel` substitui o texto normal pelo progresso (ex. "Enviando…
 * 40%") sem esconder a moldura — a pessoa ainda vê que é ali que os arquivos
 * entram, só que ocupado.
 */
export default function Dropzone({
  onFiles, accept, multiple = true, label = 'Arraste arquivos ou clique', hint, busy = false, busyLabel, className = '',
}) {
  const [arrastando, setArrastando] = useState(false);
  const inputRef = useRef(null);

  function tratar(lista) {
    const arquivos = Array.from(lista || []);
    if (arquivos.length) onFiles(arquivos);
  }

  return (
    <label
      className={`mf-dropzone ${className}`.trim()}
      data-arrastando={arrastando || undefined}
      data-ocupado={busy || undefined}
      onDragOver={e => { e.preventDefault(); setArrastando(true); }}
      onDragLeave={() => setArrastando(false)}
      onDrop={e => { e.preventDefault(); setArrastando(false); tratar(e.dataTransfer.files); }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="mf-dropzone__input"
        onChange={e => { tratar(e.target.files); e.target.value = ''; }}
      />
      <UploadCloud size={28} className="mf-dropzone__icone" aria-hidden="true" />
      <strong className="mf-dropzone__rotulo">{busy ? (busyLabel || 'Enviando...') : label}</strong>
      {hint && !busy && <span className="mf-dropzone__dica">{hint}</span>}
    </label>
  );
}
