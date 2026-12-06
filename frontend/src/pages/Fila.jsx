/**
 * Publicar → Fila: o que está saindo, linha por linha (como a tela Fila do
 * Nexora antigo). O painel saiu do Dashboard quando ele virou o do Nexora,
 * que também mantém a fila numa tela própria.
 */

import { List } from 'lucide-react';
import PageShell from '../components/PageShell';
import FilaDePostagens from '../components/FilaDePostagens';

export default function Fila() {
  return (
    <PageShell icon={<List size={20} />} title="Fila" subtitle="O que está saindo: filtre, veja as views e limpe o que terminou" accent="cyan">
      <FilaDePostagens />
    </PageShell>
  );
}
