import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import api from '../services/api';
import PageShell from '../components/PageShell';
import Segmentado from '../components/Segmentado';
import ConfirmModal from '../components/ConfirmModal';
import { EsqueletoLista, Vazio, Falha } from '../components/Estados';
import { Avatar, Badge, Button, Dialog, TextField } from '../design/components';
import { useServerEvents } from '../services/useServerEvents';

/**
 * Usuários da plataforma — só o admin chega aqui.
 *
 * Quem se cadastra entra como "pendente" e só acessa depois de aprovado.
 * Bloquear corta o acesso na hora e pausa os envios da pessoa;
 * apagar leva tudo dela e pede o e-mail digitado, porque não tem volta.
 */

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const FILTROS = [
  { value: 'pendente',  label: 'Pendentes' },
  { value: 'ativo',     label: 'Ativos' },
  { value: 'bloqueado', label: 'Bloqueados' },
  { value: 'recusado',  label: 'Recusados' },
  { value: '',          label: 'Todos' },
];

const STATUS = {
  pendente:  { rotulo: 'Pendente',  tone: 'warning' },
  ativo:     { rotulo: 'Ativo',     tone: 'success' },
  bloqueado: { rotulo: 'Bloqueado', tone: 'danger' },
  recusado:  { rotulo: 'Recusado',  tone: 'neutral' },
};

const data = d => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

const icone = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="7" r="3"/><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2"/><path d="M16 11l2 2 4-4"/>
  </svg>
);

export default function Usuarios() {
  const [filtro, setFiltro] = useState('pendente');
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState('');
  const [agindo, setAgindo] = useState(null);           // id em ação
  const [confirmar, setConfirmar] = useState(null);     // { u, acao }
  const [apagar, setApagar] = useState(null);           // usuário
  const [digitado, setDigitado] = useState('');

  const carregar = useCallback(() => api.get('/usuarios', { params: filtro ? { status: filtro } : {} })
    .then(({ data: d }) => { setLista(d.usuarios || []); setErro(''); })
    .catch(e => setErro(e.response?.data?.error || e.message)), [filtro]);

  useEffect(() => { carregar(); }, [carregar]);
  useServerEvents(['usuarios'], carregar);

  async function agir(u, acao) {
    setAgindo(u.id);
    try {
      const { data: d } = await api.post(`/usuarios/${u.id}/${acao}`);
      const msg = {
        aprovar: `${u.nome} aprovado — já pode entrar.`,
        recusar: `Cadastro de ${u.nome} recusado.`,
        bloquear: `${u.nome} bloqueado${d.pausados?.envios ? ` — ${d.pausados.envios} envio(s) pausado(s)` : ''}.`,
        reativar: `${u.nome} reativado.`,
        '2fa/desligar': `Dois fatores de ${u.nome} desligado — entra só com a senha.`,
      }[acao];
      toast.success(msg);
      await carregar();
    } catch (e) {
      toast.error(e.response?.data?.error || 'Não foi possível concluir');
    } finally {
      setAgindo(null);
      setConfirmar(null);
    }
  }

  async function confirmarApagar() {
    const u = apagar;
    setAgindo(u.id);
    try {
      await api.delete(`/usuarios/${u.id}`, { data: { confirmacao: digitado.trim().toLowerCase() } });
      toast.success(`${u.nome} e tudo que era dele foram apagados.`);
      setApagar(null);
      setDigitado('');
      await carregar();
    } catch (e) {
      toast.error(e.response?.data?.error || 'Não foi possível apagar');
    } finally {
      setAgindo(null);
    }
  }

  const botoes = u => {
    const b = (acao, rotulo, variant = 'secondary') => (
      <Button key={acao} variant={variant} disabled={agindo === u.id}
        onClick={() => (['bloquear', 'recusar', '2fa/desligar'].includes(acao) ? setConfirmar({ u, acao }) : agir(u, acao))}>
        {rotulo}
      </Button>
    );
    if (u.papel === 'admin') return <span style={{ color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-xs)' }}>Administrador</span>;
    return [
      u.status === 'pendente' && b('aprovar', 'Aprovar', 'primary'),
      u.status === 'pendente' && b('recusar', 'Recusar', 'ghost'),
      u.status === 'recusado' && b('aprovar', 'Aprovar mesmo assim'),
      u.status === 'ativo' && b('bloquear', 'Bloquear', 'ghost'),
      u.status === 'bloqueado' && b('reativar', 'Reativar'),
      u.doisFatores && b('2fa/desligar', 'Desligar 2FA', 'ghost'),
      <Link key="atividade" to={`/atividade?usuario=${u.id}`} className="mf-btn mf-btn--ghost">Atividade</Link>,
      <Button key="apagar" variant="danger" disabled={agindo === u.id}
        onClick={() => { setApagar(u); setDigitado(''); }}>Apagar</Button>,
    ].filter(Boolean);
  };

  return (
    <PageShell icon={icone} title="Usuários" subtitle="Aprove cadastros, bloqueie e gerencie quem usa a plataforma" accent="cyan">
      <div style={{ marginBottom: 'var(--mf-4)' }}>
        <Segmentado opcoes={FILTROS} valor={filtro} onChange={v => { setLista(null); setFiltro(v); }} mod="sistema" />
      </div>

      {erro ? (
        <Falha titulo="Não foi possível carregar os usuários" detalhe={erro} onTentar={carregar} />
      ) : lista === null ? (
        <EsqueletoLista itens={4} />
      ) : !lista.length ? (
        <Vazio icone={icone}
          titulo={filtro === 'pendente' ? 'Nenhum cadastro esperando aprovação' : 'Nenhum usuário aqui'}
          descricao={filtro === 'pendente' ? 'Quando alguém pedir acesso pela tela de login, o pedido aparece aqui — e você recebe um aviso.' : ''} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--mf-3)' }}>
          {lista.map(u => {
            const st = STATUS[u.status] || STATUS.recusado;
            return (
              <div key={u.id} className="mf-card" style={{
                display: 'flex', alignItems: 'center', gap: 'var(--mf-3)', flexWrap: 'wrap', padding: 'var(--mf-4)',
              }}>
                <Avatar src={u.avatar ? `${API}${u.avatar}` : undefined} name={u.nome || u.email} />
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ color: 'var(--mf-text)', fontSize: 'var(--mf-t-body)' }}>{u.nome || '—'}</strong>
                    <Badge tone={st.tone}>{st.rotulo}</Badge>
                  </div>
                  <div style={{ color: 'var(--mf-text-2)', fontSize: 'var(--mf-t-sm)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email || '—'}</div>
                  <div style={{ color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-xs)', marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <span>Cadastro: {data(u.criadoEm)}</span>
                    {u.status !== 'pendente' && <span>Último acesso: {data(u.ultimoLogin)}</span>}
                    <span>{u.contas} conta(s) · {u.publicacoes} publicação(ões){u.doisFatores ? ' · 2FA ligado' : ''}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{botoes(u)}</div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={!!confirmar}
        title={{
          bloquear: `Bloquear ${confirmar?.u.nome}?`,
          '2fa/desligar': `Desligar o dois fatores de ${confirmar?.u.nome}?`,
        }[confirmar?.acao] || `Recusar o cadastro de ${confirmar?.u.nome}?`}
        message={{
          bloquear: 'O acesso é cortado na hora, e os envios dele são pausados. Dá para reativar depois.',
          '2fa/desligar': 'Para quem perdeu o celular e os códigos de reserva. A pessoa passa a entrar só com a senha até ligar de novo em Minha Conta.',
        }[confirmar?.acao] || 'A pessoa não vai conseguir entrar. Se mudar de ideia, dá para aprovar depois.'}
        confirmLabel={{ bloquear: 'Bloquear', '2fa/desligar': 'Desligar' }[confirmar?.acao] || 'Recusar'}
        carregando={!!agindo}
        onConfirm={() => agir(confirmar.u, confirmar.acao)}
        onCancel={() => setConfirmar(null)}
      />

      <Dialog
        open={!!apagar}
        onClose={() => setApagar(null)}
        title={apagar ? `Apagar ${apagar.nome}?` : ''}
        footer={<>
          <Button variant="ghost" onClick={() => setApagar(null)}>Cancelar</Button>
          <Button variant="danger"
            disabled={!apagar || digitado.trim().toLowerCase() !== apagar.email || agindo === apagar?.id}
            onClick={confirmarApagar}>
            Apagar para sempre
          </Button>
        </>}
      >
        {apagar && (
          <>
            <p style={{ margin: '0 0 var(--mf-4)', color: 'var(--mf-text-2)', fontSize: 'var(--mf-t-sm)', lineHeight: 1.6 }}>
              Sai tudo dele: contas conectadas, envios, biblioteca e métricas. <strong>Não tem volta.</strong>
            </p>
            <TextField
              data-autofoco
              label="Confirmação"
              hint={<>Digite <strong style={{ color: 'var(--mf-text)' }}>{apagar.email}</strong> para confirmar</>}
              value={digitado}
              onChange={e => setDigitado(e.target.value)}
            />
          </>
        )}
      </Dialog>
    </PageShell>
  );
}
