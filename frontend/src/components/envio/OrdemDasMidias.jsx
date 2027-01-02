import { ArrowDownUp, Repeat } from 'lucide-react';
import { Select, Switch } from '../../design/components';
import { ORDENS, ORDENS_DO_UPLOAD } from '../../services/planoDeEnvio';
import Linha from './Linha';

const opcoes = l => l.map(o => ({ value: o.id, label: o.rotulo }));

/** Em que ordem as mídias saem e se a lista recomeça quando acaba. */
export default function OrdemDasMidias({ ordem, onOrdem, doUpload, loop, onLoop, quantas }) {
  if (!quantas && !loop) return null;
  return (
    <div className="ajustes ajustes--lado">
      {quantas > 1 && (
        <Linha icone={ArrowDownUp} titulo="Ordem">
          <Select aria-label="Ordem das mídias" options={opcoes(doUpload ? ORDENS_DO_UPLOAD : ORDENS)}
            value={doUpload && ordem !== 'embaralhar' ? 'selecao' : ordem} onValueChange={onOrdem} />
        </Linha>
      )}
      <Linha icone={Repeat} titulo="Repetir sempre" sub="recomeça quando acabar">
        <Switch checked={loop} onChange={onLoop} label="Repetir sempre" />
      </Linha>
    </div>
  );
}
