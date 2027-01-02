import { ArrowDownUp, Repeat } from 'lucide-react';
import { Switch } from '../../design/components';
import { ORDENS, ORDENS_DO_UPLOAD } from '../../services/planoDeEnvio';
import Fichas from './Fichas';
import Linha from './Linha';

/** Em que ordem as mídias saem e se a lista recomeça quando acaba. */
export default function OrdemDasMidias({ ordem, onOrdem, doUpload, loop, onLoop, quantas }) {
  return (
    <div className="envio-linhas midias-ordem">
      {quantas > 1 && (
        <Linha icone={ArrowDownUp} titulo="Ordem">
          <Fichas rotulo="Ordem das mídias" opcoes={doUpload ? ORDENS_DO_UPLOAD : ORDENS}
            valor={doUpload && ordem !== 'embaralhar' ? 'selecao' : ordem} onChange={onOrdem} />
        </Linha>
      )}
      <Linha icone={Repeat} titulo="Repetir sempre" sub="recomeça quando acabar">
        <Switch checked={loop} onChange={onLoop} label="Repetir sempre" />
      </Linha>
    </div>
  );
}
