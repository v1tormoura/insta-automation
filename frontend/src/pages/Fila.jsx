/**
 * Publicar → Fila: o que está saindo, envio por envio. O painel saiu do
 * Dashboard quando ele virou o do Nexora, que também mantém a fila numa tela
 * própria.
 */

import { List } from 'lucide-react';
import PageShell from '../components/PageShell';
import FilaDePostagens from '../components/FilaDePostagens';

export default function Fila() {
  return (
    <PageShell icon={<List size={20} />} title="Fila" subtitle="Cada envio, o que já saiu e o que deu errado em cada conta" accent="cyan">
      <FilaDePostagens />
    </PageShell>
  );
}
