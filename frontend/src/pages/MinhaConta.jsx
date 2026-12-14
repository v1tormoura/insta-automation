/**
 * Minha Conta — no visual do Nexora antigo (publicador: features/settings/
 * SettingsPage.tsx): foto de perfil e dados, login em dois fatores,
 * personalização à esquerda; senha e notificações à direita.
 *
 * A foto é reduzida no navegador (256×256, recorte central, WebP) antes de
 * subir, como lá: foto de celular (3–8 MB, às vezes HEIC convertido) entra
 * sem esbarrar no limite de tamanho do servidor.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell, BellRing, Camera, Check, Copy, Download, Eye, History, KeyRound, Languages, Loader2, Lock, Moon, Palette, Save, Send, ShieldCheck,
  ShieldOff, Smartphone, Sparkles, Sun, Trash2, UserRound,
} from 'lucide-react';
import api from '../services/api';
import { avisar } from '../services/avisos';
import { avisarTopo } from '../services/contaDoUsuario';
import { salvar as salvarPreferencias, lidas as lerPreferencias } from '../services/preferencias';
import { notificacaoDoNavegador } from '../services/notificacaoNavegador';
import { cn } from '../nexora/lib';
import { Button, Card, Skeleton, UserAvatar } from '../nexora/ui';
import { Input, Label, Switch } from './presell/partes';

const erroDe = e => e?.response?.data?.error || e?.message || 'Tente de novo.';

/** Reduz a foto no navegador (256×256, recorte central) antes de enviar. */
async function reduzirFoto(arquivo) {
  if (!arquivo?.type?.startsWith('image/')) throw new Error('Escolha uma imagem (JPG, PNG ou WebP).');
  const bitmap = await createImageBitmap(arquivo);
  const lado = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Seu navegador não conseguiu preparar a foto.');
  ctx.drawImage(bitmap, (bitmap.width - lado) / 2, (bitmap.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  bitmap.close?.();
  const tipo = canvas.toDataURL('image/webp', 0.85).startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
  return new Promise((ok, falha) => canvas.toBlob(b => (b ? ok(b) : falha(new Error('Não deu para preparar a foto.'))), tipo, 0.85));
}

/* ── Peças ─────────────────────────────────────────────────────────────── */

function Secao({ icon: Icon, title, description, children, className }) {
  return (
    <Card className={cn('p-5 sm:p-6', className)}>
      <div className="mb-5 flex items-start gap-3">
        <span className="nx-icon-tile size-9 rounded-xl"><Icon className="size-4" aria-hidden /></span>
        <div className="min-w-0 space-y-1">
          <h2 className="leading-none font-semibold tracking-tight">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className="space-y-5">{children}</div>
    </Card>
  );
}

function Linha({ icon: Icon, title, hint, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        {Icon && <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
        <div className="min-w-0">
          <p className="text-sm font-medium">{title}</p>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const Separador = () => <div className="h-px bg-border" aria-hidden />;

/* ── Perfil ────────────────────────────────────────────────────────────── */

function Perfil({ conta, setConta }) {
  const [nome, setNome] = useState(conta.nome || '');
  const [email, setEmail] = useState(conta.email || '');
  const [salvando, setSalvando] = useState('');
  const ref = useRef(null);
  const mudou = nome.trim() !== (conta.nome || '') || email.trim() !== (conta.email || '');

  const salvar = async () => {
    setSalvando('dados');
    try {
      const { data } = await api.put('/conta', { nome: nome.trim(), email: email.trim() });
      setConta(c => ({ ...c, ...data }));
      avisarTopo();
      avisar('success', 'Dados salvos.');
    } catch (e) {
      avisar('error', 'Não deu para salvar', erroDe(e));
    } finally {
      setSalvando('');
    }
  };

  const trocarFoto = async arquivo => {
    if (!arquivo) return;
    setSalvando('foto');
    try {
      const reduzida = await reduzirFoto(arquivo);
      const corpo = new FormData();
      corpo.append('foto', reduzida, reduzida.type === 'image/webp' ? 'foto.webp' : 'foto.jpg');
      const { data } = await api.post('/conta/foto', corpo);
      setConta(c => ({ ...c, avatar: data.avatar }));
      avisarTopo();
      avisar('success', 'Foto atualizada.');
    } catch (e) {
      avisar('error', 'Não deu para trocar a foto', erroDe(e));
    } finally {
      setSalvando('');
      if (ref.current) ref.current.value = '';
    }
  };

  const removerFoto = async () => {
    setSalvando('foto');
    try {
      await api.delete('/conta/foto');
      setConta(c => ({ ...c, avatar: '' }));
      avisarTopo();
      avisar('success', 'Foto removida.');
    } catch (e) {
      avisar('error', 'Não deu para remover', erroDe(e));
    } finally {
      setSalvando('');
    }
  };

  return (
    <Secao icon={UserRound} title="Foto de perfil e dados" description="Como você aparece no painel e com que e-mail entra.">
      <div className="flex items-center gap-4">
        <div className="relative">
          <UserAvatar user={{ name: conta.nome, avatarUrl: conta.avatar }} className="size-20 text-xl" />
          <button
            type="button"
            onClick={() => ref.current?.click()}
            className="absolute -right-1 -bottom-1 grid size-8 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-[var(--nx-glow-primary)]"
            aria-label="Alterar foto de perfil"
          >
            {salvando === 'foto' ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
          </button>
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Foto de perfil</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={salvando === 'foto'} onClick={() => ref.current?.click()}>Alterar foto</Button>
            {conta.avatar && <Button size="sm" variant="ghost" disabled={salvando === 'foto'} onClick={removerFoto}><Trash2 /> Remover</Button>}
          </div>
          <p className="text-[11.5px] text-muted-foreground">Qualquer foto: ela é recortada e reduzida antes de subir.</p>
          <input ref={ref} type="file" accept="image/*" hidden data-testid="avatar-input" onChange={e => trocarFoto(e.target.files?.[0])} />
        </div>
      </div>
      <Separador />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="mc-nome">Nome</Label>
          <Input id="mc-nome" value={nome} onChange={e => setNome(e.target.value)} maxLength={80} />
          <p className="text-[11.5px] text-muted-foreground">Pode ser um apelido: é o nome do topo do painel e do ranking de usuários.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="mc-email">E-mail cadastrado</Label>
          <Input id="mc-email" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={160} autoComplete="email" />
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {conta.papel === 'admin'
            ? 'O administrador entra pelo usuário do servidor; o e-mail fica guardado para registro.'
            : 'É com este e-mail que você entra — e é para ele que vai o link de “Esqueci minha senha”.'}
        </p>
      </div>
      <div className="flex justify-end">
        <Button disabled={!mudou || nome.trim().length < 2 || salvando === 'dados'} onClick={salvar}>
          {salvando === 'dados' ? <Loader2 className="animate-spin" /> : <Save />} Salvar dados
        </Button>
      </div>
    </Secao>
  );
}

/* ── Senha ─────────────────────────────────────────────────────────────── */

function Senha({ conta, setConta }) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [de_novo, setDeNovo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const minimo = conta.minimoDaSenha || 8;
  const curta = nova.length > 0 && nova.length < minimo;
  const diferente = de_novo.length > 0 && de_novo !== nova;

  const trocar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put('/conta/senha', { atual, nova, confirmacao: de_novo });
      setConta(c => ({ ...c, ...data }));
      setAtual(''); setNova(''); setDeNovo('');
      avisar('success', 'Senha trocada.', data.aviso || 'A nova senha já vale no próximo login.');
    } catch (e) {
      avisar('error', 'Não deu para trocar', erroDe(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Secao icon={Lock} title="Trocar senha" description="Confirme a senha atual e escolha a nova.">
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="mc-atual">Senha atual</Label>
          <Input id="mc-atual" type="password" autoComplete="current-password" value={atual} onChange={e => setAtual(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="mc-nova">Nova senha</Label>
          <Input id="mc-nova" type="password" autoComplete="new-password" value={nova} onChange={e => setNova(e.target.value)} aria-invalid={curta} />
          {curta && <p className="text-xs text-destructive">Muito curta.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="mc-nova2">Confirmar nova senha</Label>
          <Input id="mc-nova2" type="password" autoComplete="new-password" value={de_novo} onChange={e => setDeNovo(e.target.value)} aria-invalid={diferente} />
          {diferente && <p className="text-xs text-destructive">As senhas não são iguais.</p>}
        </div>
        <p className="text-xs text-muted-foreground">
          Mínimo de {minimo} caracteres. Sua sessão continua aberta neste aparelho.
          {conta.senhaTrocadaEm && ` Trocada em ${new Date(conta.senhaTrocadaEm).toLocaleDateString('pt-BR')}.`}
        </p>
      </div>
      <Button className="w-full" disabled={!atual || nova.length < minimo || nova !== de_novo || salvando} onClick={trocar}>
        {salvando ? <Loader2 className="animate-spin" /> : <KeyRound />} Trocar senha
      </Button>
      {conta.senhaDoAmbienteAtiva && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
          A senha de <code>AUTH_PASSWORD</code> continua entrando, como recuperação — é ela que evita ficar trancado para fora se o banco cair. Para
          desativá-la, troque-a no <code>.env</code> do servidor e reinicie o backend.
        </p>
      )}
    </Secao>
  );
}

/* ── Dois fatores ──────────────────────────────────────────────────────── */

function DoisFatores() {
  const [estado, setEstado] = useState(null);
  const [config, setConfig] = useState(null);
  const [codigos, setCodigos] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [desligando, setDesligando] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => { api.get('/conta/2fa').then(r => setEstado(r.data)).catch(() => setEstado({ ativo: false })); }, []);

  const chamar = async fn => {
    setOcupado(true);
    try { await fn(); } catch (e) { avisar('error', 'Não deu certo', erroDe(e)); } finally { setOcupado(false); }
  };
  const iniciar = () => chamar(async () => { const r = await api.post('/conta/2fa/iniciar'); setConfig(r.data); setCodigo(''); });
  const ativar = () => chamar(async () => {
    const r = await api.post('/conta/2fa/ativar', { codigo });
    const { codigos: c, ...resto } = r.data;
    setEstado(resto); setCodigos(c); setConfig(null); setCodigo('');
    avisar('success', 'Login em duas etapas ativado.', 'Guarde os códigos de reserva.');
  });
  const desativar = () => chamar(async () => {
    const r = await api.post('/conta/2fa/desativar', { senha, codigo });
    setEstado(r.data); setDesligando(false); setSenha(''); setCodigo(''); setCodigos(null);
    avisar('success', 'Login em duas etapas desativado.');
  });
  const novaReserva = () => chamar(async () => {
    const r = await api.post('/conta/2fa/reserva', { codigo });
    const { codigos: c, ...resto } = r.data;
    setEstado(resto); setCodigos(c); setCodigo('');
  });

  const texto = codigos ? `Códigos de reserva — GhostReels\n${codigos.join('\n')}\n\nCada um vale uma vez.` : '';
  const baixar = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
    a.download = 'nexora-codigos-de-reserva.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const campoCodigo = (
    <Input inputMode="numeric" autoComplete="one-time-code" placeholder="Código de 6 dígitos" value={codigo} onChange={e => setCodigo(e.target.value)} maxLength={12} className="font-mono tracking-widest" />
  );

  return (
    <Secao icon={ShieldCheck} title="Login em dois fatores" description="Um código do celular além da senha, e o histórico de acessos.">
      {!estado ? <Skeleton className="h-10 rounded-xl" /> : (
        <>
          <Linha
            icon={Smartphone}
            title="Login em dois fatores"
            hint={estado.ativo ? `Ativo: pedimos o código do app autenticador · ${estado.reservaRestante ?? 0} código(s) de reserva sobrando.` : 'Proteja a conta com um código do celular além da senha.'}
          >
            <Switch checked={!!estado.ativo} disabled={ocupado} label="Login em dois fatores" onChange={on => (on ? iniciar() : setDesligando(true))} />
          </Linha>

          {codigos && (
            <div className="space-y-2 rounded-xl border border-warning/30 bg-warning/10 p-3">
              <p className="text-xs font-semibold text-warning">Guarde estes códigos agora — eles não aparecem de novo</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-xs">{codigos.map(c => <span key={c}>{c}</span>)}</div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(texto).then(() => avisar('success', 'Copiado.'))}><Copy /> Copiar</Button>
                <Button size="sm" variant="outline" onClick={baixar}><Download /> Baixar .txt</Button>
                <Button size="sm" variant="ghost" onClick={() => setCodigos(null)}>Já guardei</Button>
              </div>
            </div>
          )}

          {config && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">1. No app autenticador (Google Authenticator, Authy, 1Password…), toque em + e leia o QR code:</p>
              <div className="w-fit rounded-2xl bg-white p-3"><img src={config.qr} alt="QR code para o app autenticador" className="size-44" /></div>
              <div className="flex items-center gap-2 rounded-xl border bg-surface-2/40 px-3 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-xs">{config.segredo}</code>
                <Button size="icon-sm" variant="ghost" aria-label="Copiar chave" onClick={() => navigator.clipboard?.writeText(config.segredo).then(() => avisar('success', 'Chave copiada.'))}><Copy /></Button>
              </div>
              <p className="text-sm text-muted-foreground">2. Digite o código que o app mostra:</p>
              {campoCodigo}
              <div className="flex gap-2">
                <Button className="flex-1" disabled={ocupado || codigo.replace(/\D/g, '').length !== 6} onClick={ativar}><Check /> Confirmar e ativar</Button>
                <Button variant="ghost" onClick={() => setConfig(null)}>Cancelar</Button>
              </div>
            </div>
          )}

          {estado.ativo && desligando && (
            <div className="space-y-2">
              <Input type="password" autoComplete="current-password" placeholder="Sua senha" value={senha} onChange={e => setSenha(e.target.value)} />
              {campoCodigo}
              <div className="flex gap-2">
                <Button className="flex-1" disabled={ocupado || !senha || !codigo} onClick={desativar}><ShieldOff /> Desligar dois fatores</Button>
                <Button variant="ghost" onClick={() => setDesligando(false)}>Cancelar</Button>
              </div>
              <p className="text-xs text-muted-foreground">Vale o código do app ou um de reserva.</p>
            </div>
          )}

          {estado.ativo && !desligando && !codigos && (
            <div className="space-y-2">
              {campoCodigo}
              <Button size="sm" variant="outline" disabled={ocupado || !codigo} onClick={novaReserva}><KeyRound /> Gerar códigos de reserva novos</Button>
            </div>
          )}

          <Separador />
          <Linha icon={History} title="Atividade da conta" hint="Logins e ações feitas no painel.">
            <Link to="/atividade" className="inline-flex h-8 items-center rounded-lg border bg-card/70 px-3 text-[13px] font-semibold transition hover:border-primary/50 hover:bg-primary/10">Ver atividade</Link>
          </Linha>
        </>
      )}
    </Secao>
  );
}

/* ── Notificações ──────────────────────────────────────────────────────── */

const AVISOS_RAPIDOS = [
  { id: 'contaViews', title: 'Views da conta', hint: 'Quando uma conta bate uma marca boa de visualizações no dia' },
  { id: 'postPublicado', title: 'Publicado', hint: 'Quando cada publicação sai no Instagram' },
  { id: 'storyViews', title: 'Views nos stories', hint: 'Quando um story cruza um marco de visualizações' },
];

function Aparelho() {
  const [estado, setEstado] = useState(null);
  const [ligado, setLigado] = useState(() => notificacaoDoNavegador.ligada() && notificacaoDoNavegador.permissao() === 'granted');
  const [diagnostico] = useState(() => notificacaoDoNavegador.diagnostico());
  const [ocupado, setOcupado] = useState('');
  const ler = useCallback(async () => { try { setEstado(await notificacaoDoNavegador.estadoLocal()); } catch { setEstado(null); } }, []);
  useEffect(() => { ler(); }, [ler]);

  const alternar = async v => {
    setOcupado('ligar');
    try {
      if (!v) {
        await notificacaoDoNavegador.desligar();
        setLigado(false);
        avisar('success', 'Notificações desligadas neste aparelho.');
      } else {
        const r = await notificacaoDoNavegador.ligar();
        setLigado(r.ok);
        avisar(r.ok ? 'success' : 'warning', r.ok ? 'Notificações ativadas neste aparelho.' : 'Não foi possível ativar', r.ok ? '' : r.texto);
      }
      await ler();
    } finally {
      setOcupado('');
    }
  };

  const testar = async () => {
    setOcupado('teste');
    try {
      const { data } = await api.post('/notificacoes/push/testar', { metrica: 'contaViews' });
      avisar(data.enviados ? 'success' : 'warning', data.enviados ? 'Teste enviado. Deve chegar em segundos.' : 'Nenhum aparelho recebeu.', data.enviados ? '' : 'Desligue e ligue de novo aqui.');
    } catch (e) {
      avisar('error', 'Não deu para enviar', erroDe(e));
    } finally {
      setOcupado('');
    }
  };

  const status = !diagnostico.pode ? diagnostico.texto : ligado ? 'Ativas neste aparelho.' : 'Desligadas neste aparelho.';
  return (
    <div className="space-y-3 rounded-2xl border bg-gradient-to-br from-primary/10 via-transparent to-transparent p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', ligado ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
            <BellRing className="size-4" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold">Notificações neste aparelho</p>
            <p className="text-xs text-muted-foreground">{status}</p>
            {estado?.servidor?.total > 0 && <p className="mt-0.5 text-[11px] text-muted-foreground">{estado.servidor.total} aparelho(s) recebendo avisos.</p>}
          </div>
        </div>
        <Switch checked={ligado} disabled={!diagnostico.pode || !!ocupado} label="Notificações neste aparelho" onChange={alternar} />
      </div>
      {ligado && (
        <Button size="sm" variant="outline" disabled={!!ocupado} onClick={testar}>
          {ocupado === 'teste' ? <Loader2 className="animate-spin" /> : <Send />} Enviar notificação de teste
        </Button>
      )}
    </div>
  );
}

function Notificacoes({ conta, setConta }) {
  const [ativos, setAtivos] = useState(null);
  useEffect(() => { api.get('/notificacoes/config').then(r => setAtivos(r.data.ativos || {})).catch(() => setAtivos({})); }, []);

  const mudarAviso = async (id, v) => {
    const antes = ativos;
    setAtivos(a => ({ ...a, [id]: v }));
    try { await api.put('/notificacoes/config', { ativos: { ...antes, [id]: v } }); }
    catch { setAtivos(antes); avisar('error', 'Não deu para salvar', 'O interruptor voltou ao que estava.'); }
  };
  const mudarPrivacidade = async parcial => {
    const antes = conta.notificacoes;
    setConta(c => ({ ...c, notificacoes: { ...c.notificacoes, ...parcial } }));
    try { await api.put('/conta/preferencias', { notificacoes: parcial }); }
    catch (e) { setConta(c => ({ ...c, notificacoes: antes })); avisar('error', 'Não deu para salvar', erroDe(e)); }
  };

  return (
    <Secao icon={Bell} title="Notificações" description="Os principais avisos. Textos e os outros avisos ficam em Notificações → Configurar.">
      <Aparelho />
      <div className="space-y-4">
        {AVISOS_RAPIDOS.map(a => (
          <Linha key={a.id} title={a.title} hint={a.hint}>
            <Switch checked={!!ativos?.[a.id]} disabled={!ativos} label={a.title} onChange={v => mudarAviso(a.id, v)} />
          </Linha>
        ))}
      </div>
      <Separador />
      <div className="space-y-4">
        <Linha icon={Eye} title="Mostrar nome na notificação" hint="O @ da conta aparece no texto do aviso">
          <Switch checked={conta.notificacoes?.mostrarNome !== false} label="Mostrar nome na notificação" onChange={v => mudarPrivacidade({ mostrarNome: v })} />
        </Linha>
        <Linha icon={Eye} title="Mostrar valor na notificação" hint="Visualizações, curtidas e alcance aparecem no texto">
          <Switch checked={conta.notificacoes?.mostrarValor !== false} label="Mostrar valor na notificação" onChange={v => mudarPrivacidade({ mostrarValor: v })} />
        </Linha>
        <p className="flex items-start gap-2 rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden /> O aviso aparece na tela de bloqueio do celular, onde quem estiver perto lê. Desligar troca o dado por um termo genérico antes de a mensagem ser montada — não esconde depois.
        </p>
      </div>
      <Link to="/settings/notificacoes" className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border bg-card/70 text-sm font-semibold transition hover:border-primary/50 hover:bg-primary/10">
        <Sparkles className="size-4" aria-hidden /> Configurar todos os avisos
      </Link>
    </Secao>
  );
}

/* ── Personalização ────────────────────────────────────────────────────── */

const TEMAS = [
  { id: 'escuro', label: 'Escuro', icon: Moon },
  { id: 'claro', label: 'Claro', icon: Sun },
];
const IDIOMAS = [['pt', 'Português (BR)'], ['en', 'English'], ['es', 'Español']];

function Personalizacao({ conta, setConta }) {
  const pref = conta.preferencias || {};
  const mudar = async parcial => {
    const p = { ...pref, ...parcial };
    setConta(c => ({ ...c, preferencias: p }));
    salvarPreferencias(p);
    try { await api.put('/conta/preferencias', { preferencias: parcial }); }
    catch { avisar('warning', 'Aplicado só neste aparelho', 'Não deu para gravar no servidor — outro aparelho vai abrir com a preferência antiga.'); }
  };
  const botao = (ativo, conteudo, onClick, key) => (
    <button
      key={key}
      type="button"
      aria-pressed={ativo}
      onClick={onClick}
      className={cn('flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition', ativo ? 'border-primary bg-primary/10 text-primary shadow-[var(--nx-glow-primary)]' : 'hover:bg-muted/50')}
    >
      {conteudo}
    </button>
  );
  return (
    <Secao icon={Palette} title="Personalização & Aparência">
      <div className="space-y-2">
        <p className="text-sm font-medium">Tema</p>
        <div className="grid grid-cols-2 gap-2">
          {TEMAS.map(t => botao(pref.tema === t.id, <><t.icon className="size-4" aria-hidden />{t.label}</>, () => mudar({ tema: t.id }), t.id))}
        </div>
      </div>
      <Linha icon={Languages} title="Idioma" hint="O idioma de todas as telas do painel.">
        <select
          value={pref.idioma || lerPreferencias().idioma || 'pt'}
          onChange={e => mudar({ idioma: e.target.value })}
          className="h-9 w-[160px] cursor-pointer rounded-xl border border-input bg-surface-2/40 px-3 text-sm outline-none focus:border-primary/60"
          aria-label="Idioma"
        >
          {IDIOMAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Linha>
      <div className="space-y-2">
        <p className="text-sm font-medium">Animação de fundo</p>
        <div className="grid grid-cols-2 gap-2">
          {[[true, 'Ligada'], [false, 'Desligada']].map(([v, l]) => botao(!!pref.fundoAnimado === v, l, () => mudar({ fundoAnimado: v }), l))}
        </div>
        <p className="text-xs text-muted-foreground">
          Filamentos e brilhos vermelhos que derivam devagar atrás do conteúdo. Desligada, o fundo continua igual, só que parado. Quem pediu menos movimento ao sistema recebe o fundo parado de qualquer forma.
        </p>
      </div>
    </Secao>
  );
}

/* ── Tela ──────────────────────────────────────────────────────────────── */

export default function MinhaConta() {
  const [conta, setConta] = useState(null);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    api.get('/conta').then(r => setConta(r.data)).catch(e => setErro(erroDe(e)));
  }, []);

  return (
    <div className="nx mx-auto max-w-6xl space-y-6 pb-10" data-testid="pagina-minha-conta">
      <div>
        <h1 className="text-3xl leading-none font-extrabold tracking-tight">Minha conta</h1>
        <p className="mt-2 text-[13.5px] text-muted-foreground">Seus dados, sua senha e como o painel se comporta.</p>
      </div>
      {erro && <Card className="p-6 text-sm text-destructive">{erro}</Card>}
      {!conta && !erro ? (
        <div className="grid gap-6 lg:grid-cols-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-64 rounded-2xl" />)}</div>
      ) : conta && (
        /* Duas colunas que empilham sozinhas: nenhum buraco entre cartões de alturas diferentes. */
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-6">
            <Perfil conta={conta} setConta={setConta} />
            <DoisFatores />
            <Personalizacao conta={conta} setConta={setConta} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <Senha conta={conta} setConta={setConta} />
            <Notificacoes conta={conta} setConta={setConta} />
          </div>
        </div>
      )}
    </div>
  );
}
