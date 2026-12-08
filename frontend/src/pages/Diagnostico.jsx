/**
 * Diagnóstico — o que a Meta responde AGORA × o que o painel guardou e
 * calculou, conta por conta (stories, melhor post, seguidores), e por que um
 * envio não publicou (fila, envios ativos, últimos erros, cota da Meta).
 *
 * No topo, "Problemas encontrados": o que está errado e o que fazer, em
 * português simples (services/diagnostico.js) — com o teste REAL de download
 * da Meta (domínio × IP da VPS), que roda sozinho ao abrir a tela.
 *
 * O botão "Copiar relatório" junta tudo num texto para mandar ao suporte.
 */

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ClipboardCopy, Loader2, RefreshCw, Stethoscope, XCircle } from 'lucide-react';
import api from '../services/api';
import { avisar } from '../services/avisos';
import { problemas, testeEmTexto } from '../services/diagnostico';
import { cn, formatNumber } from '../nexora/lib';
import { Button, Card, ErrorState } from '../nexora/ui';

const hora = d => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const n = v => (v === null || v === undefined ? '—' : typeof v === 'number' ? formatNumber(v) : String(v));
const meta = m => (m?.meta ? Object.entries(m.meta).map(([k, v]) => `${k}=${n(v)}`).join(' ') : 'sem resposta');

/** O relatório em texto puro (o que vai para o suporte). */
function relatorio(d, teste) {
  const L = [];
  L.push(`DIAGNÓSTICO ${hora(d.geradoEm)} · fuso ${d.fuso} · hoje ${d.hoje} · medição diária desde ${d.medicaoDiaria?.desde || '—'} (${d.medicaoDiaria?.linhas} linhas)`);
  L.push(`versão no ar: ${d.servidor?.versao || 'desconhecida (rode ./deploy.sh na VPS)'}${d.servidor?.versaoEm ? ` de ${hora(d.servidor.versaoEm)}` : ''} · servidor no ar desde ${hora(d.servidor?.noArDesde)}`);
  const lista = problemas(d, teste);
  if (lista.length) {
    L.push('');
    L.push('PROBLEMAS');
    for (const p of lista) L.push(`  [${p.nivel}] ${p.titulo}${p.detalhe ? ` — ${p.detalhe}` : ''}`);
  }
  L.push('');
  L.push(testeEmTexto(teste));
  for (const c of d.contas || []) {
    L.push('');
    L.push(`@${c.username} · ${c.saude || ''}${c.conectada ? '' : ' · NÃO CONECTADA'}${c.erro ? ` · ERRO ${c.erro}` : ''}`);
    const s = c.seguidores || {};
    L.push(`  seguidores agora ${n(s.agora)} · base ${s.base ? `${s.base.dia}=${n(s.base.seguidores)} (ganho ${n(s.base.ganho)})` : 'nenhuma'} · perfil lido ${hora(s.ultimaLeituraPerfil)}`);
    if (c.posts) L.push(`  posts: ${c.posts.noBanco} no banco · ${c.posts.lidosHoje} lidos hoje · última leitura ${hora(c.posts.ultimaLeitura)} · views ganhas hoje ${n(c.posts.viewsGanhasHoje)}`);
    const m = c.melhorPost;
    if (m) {
      L.push(`  melhor post ${m.igMediaId} · publicado ${hora(m.publicadoEm)}${m.publicadoHoje ? ' (HOJE)' : ''} · views usadas ${n(m.viewsUsadas)} · ganho ${n(m.ganhoCalculado)}`);
      L.push(`    salvo: ${m.salvo ? `tipo ${m.salvo.tipo} views ${n(m.salvo.views)} impressions ${n(m.salvo.impressions)} alcance ${n(m.salvo.alcance)} lido ${hora(m.salvo.lidoEm)}` : 'nada'}`);
      L.push(`    meta agora (${m.metaAgora?.pedido || 'recusou'}): ${meta(m.metaAgora)}${m.metaAgora?.recusas?.length ? ` · recusas: ${m.metaAgora.recusas.join(' | ')}` : ''}`);
      L.push(`    dias: ${(m.numerosDoDia || []).map(x => `${x.dia}=${n(x.views)}(1ª ${n(x.primeirasDoDia)})`).join(' · ') || 'nenhum'}`);
    }
    const st = c.stories;
    if (st?.erroNaLista) L.push(`  stories: ERRO NA LISTA ${st.erroNaLista}`);
    else if (st) {
      L.push(`  stories: ${st.noArAgora} no ar agora · ${st.lidosHoje} lidos hoje · views calculadas hoje ${n(st.viewsCalculadasHoje)}`);
      for (const it of st.itens || []) {
        L.push(`    story ${it.id} ${hora(it.publicadoEm)} · meta (${it.metaAgora?.pedido || 'recusou'}): ${meta(it.metaAgora)}${it.metaAgora?.recusas?.length ? ` · recusas: ${it.metaAgora.recusas.join(' | ')}` : ''} · salvo: ${it.salvo ? `views ${n(it.salvo.views)} lido ${hora(it.salvo.lidoEm)}` : 'nada'}`);
      }
    }
  }
  const e = d.envios || {};
  L.push('');
  L.push('ENVIOS');
  if (e.erro) L.push(`  erro: ${e.erro}`);
  const dm = e.dominio;
  if (dm) L.push(`  domínio ${dm.publicUrl || '—'} · IPv4 ${(dm.ipv4 || []).join(', ') || 'nenhum'} · IPv6 ${(dm.ipv6 || []).join(', ') || 'nenhum'} · responde pelo endereço público: ${dm.respondePeloEnderecoPublico?.ok ? 'sim' : `NÃO (${dm.respondePeloEnderecoPublico?.erro || dm.respondePeloEnderecoPublico?.status || dm.erro || '?'})`} · vídeo enviado direto à Meta: ${e.envioDiretoDeVideo ? 'sim' : 'não'}`);
  L.push(`  fila: ${(e.fila || []).map(f => `${f.name}/${f.status}=${f.n} (desde ${hora(f.maisAntigo)}${f.rodandoDesde ? `, rodando desde ${hora(f.rodandoDesde)}` : ''})`).join(' · ') || 'vazia'}`);
  for (const j of e.ativos || []) {
    L.push(`  envio "${j.name}" ${j.type}/${j.status} · rodada ${j.currentRound}/${j.totalRounds} · ✓${j.postsPublished} ✗${j.postsErrors} · ${j.contas} contas, ${j.midias} mídias · intervalo ${j.intervalMinutes} min, entre contas ${j.intervaloEntreContas} min · próxima ${hora(j.nextRoundAt)} · atualizado ${hora(j.updatedAt)}${j.lastError ? ` · erro: ${j.lastError}` : ''}`);
  }
  for (const p of e.ultimos || []) {
    L.push(`  post ${hora(p.createdAt)} ${p.status} · ${p.postType}/${p.mediaType} · ${p.publicadas}/${p.contas} contas${p.jobName ? ` · "${p.jobName}"` : ''}${p.error ? ` · ERRO: ${p.error}` : ''}`);
  }
  for (const c of e.porConta || []) {
    const r = c.podePublicar || {};
    L.push(`  @${c.username} · ${c.saude}${c.ultimoErro ? ` (${c.ultimoErro})` : ''} · pode publicar: ${r.erro ? `erro ${r.erro}` : r.pode ? 'sim' : `não — ${r.motivo || ''}${r.ate ? ` até ${hora(r.ate)}` : ''}`} · posts hoje ${n(c.postsHoje)} · cota meta ${c.cotaNaMeta?.erro ? `erro ${c.cotaNaMeta.erro}` : n(c.cotaNaMeta?.quota_usage)}`);
  }
  return L.join('\n');
}

const ICONE = {
  erro: <XCircle className="mt-0.5 size-4.5 shrink-0 text-destructive" aria-hidden />,
  aviso: <AlertTriangle className="mt-0.5 size-4.5 shrink-0 text-warning" aria-hidden />,
  ok: <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" aria-hidden />,
};

export default function Diagnostico() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [lendo, setLendo] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [teste, setTeste] = useState(null);
  const [relendo, setRelendo] = useState(false);

  /* O teste real de download: a Meta baixa uma foto daqui pelo domínio e pelo IP? */
  const testar = useCallback(async () => {
    setTeste({ carregando: true });
    try {
      const { data } = await api.post('/dashboard/diagnostico-insights/teste-meta', {}, { timeout: 180_000 });
      setTeste(data);
    } catch (e) {
      setTeste({ erro: e?.response?.data?.error || e.message || 'falhou' });
    }
  }, []);
  useEffect(() => { testar(); }, [testar]);

  /* Lê todas as contas na Meta agora (o mesmo "Sincronizar" dos Insights) e relê o diagnóstico. */
  const lerTudo = async () => {
    setRelendo(true);
    try {
      // Posts e Reels em segundo plano; os stories no ar lidos na hora.
      await Promise.all([api.post('/insights/sync'), api.post('/analytics/story-insights/sync', {}, { timeout: 120_000 })]);
      avisar('info', 'Lendo todas as contas na Meta', 'O diagnóstico atualiza sozinho em 1 minuto.');
      setTimeout(() => { ler(); setRelendo(false); }, 60_000);
    } catch (e) {
      setRelendo(false);
      avisar('error', 'Não consegui pedir a leitura', e?.response?.data?.error || e.message);
    }
  };

  const ler = useCallback(async () => {
    setLendo(true);
    setErro(null);
    try {
      const { data } = await api.get('/dashboard/diagnostico-insights', { timeout: 180_000 });
      setDados(data);
    } catch (e) {
      setErro(e);
    } finally {
      setLendo(false);
    }
  }, []);
  useEffect(() => { ler(); }, [ler]);

  const texto = dados ? relatorio(dados, teste) : '';
  const lista = dados ? problemas(dados, teste) : [];
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      avisar('error', 'Não consegui copiar', 'Selecione o texto do relatório e copie.');
    }
  };

  return (
    <div className="nx mx-auto max-w-6xl space-y-5 pb-10" data-testid="pagina-diagnostico">
      <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary">
        <ArrowLeft className="size-3.5" aria-hidden /> Dashboard
      </Link>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold tracking-[0.14em] text-primary uppercase">
            <Stethoscope className="size-3.5" aria-hidden /> Instagram · envios
          </p>
          <h1 className="mt-1 text-3xl leading-none font-extrabold tracking-tight">Diagnóstico</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] text-muted-foreground">
            O que a Meta responde agora, lado a lado com o que o painel guardou e calculou — e por que um envio não publicou. Copie o relatório e mande para o suporte.
          </p>
          {dados && (
            <p className="mt-1.5 text-[12px] text-muted-foreground" data-testid="versao-no-ar">
              Versão no ar: <strong className="font-mono text-foreground">{dados.servidor?.versao || 'desconhecida'}</strong>
              {dados.servidor?.versaoEm ? ` · de ${hora(dados.servidor.versaoEm)}` : ''}
              {dados.servidor?.noArDesde ? ` · servidor no ar desde ${hora(dados.servidor.noArDesde)}` : ''}
            </p>
          )}
        </div>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={ler} disabled={lendo}>{lendo ? <Loader2 className="animate-spin" /> : <RefreshCw />} Ler de novo</Button>
          <Button onClick={copiar} disabled={!dados}>{copiado ? <Check /> : <ClipboardCopy />} {copiado ? 'Copiado' : 'Copiar relatório'}</Button>
        </div>
      </div>

      {erro && <ErrorState error={erro} onRetry={ler} />}
      {lendo && !dados && (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" /> Lendo cada conta na Meta agora… pode levar até um minuto.
        </Card>
      )}

      {dados && (
        <>
          <Card className="space-y-3 p-4" data-testid="problemas">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">Problemas encontrados</p>
              {teste?.carregando && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin text-primary" /> testando se a Meta baixa as fotos deste servidor… (até 40 s)
                </span>
              )}
              <div className="ml-auto flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={testar} disabled={teste?.carregando}>Testar download de novo</Button>
                <Button size="sm" variant="outline" onClick={lerTudo} disabled={relendo}>{relendo ? <Loader2 className="animate-spin" /> : <RefreshCw />} Ler tudo da Meta agora</Button>
              </div>
            </div>
            <ul className="space-y-2">
              {lista.map(p => (
                <li key={p.titulo} className={cn('flex gap-2.5 rounded-xl border p-3', p.nivel === 'erro' ? 'border-destructive/40 bg-destructive/5' : p.nivel === 'aviso' ? 'border-warning/40 bg-warning/5' : 'bg-surface-2/40')}>
                  {ICONE[p.nivel]}
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold">{p.titulo}</p>
                    {p.detalhe && <p className="mt-0.5 text-[12.5px] text-muted-foreground break-words">{p.detalhe}</p>}
                  </div>
                </li>
              ))}
              {!lista.length && <li className="text-sm text-muted-foreground">Esperando o teste com a Meta…</li>}
            </ul>
          </Card>

          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="text-[10.5px] tracking-[0.1em] text-muted-foreground uppercase">
                <tr className="border-b">
                  <th className="px-4 py-3">Conta</th>
                  <th className="px-3 py-3 text-right">Views hoje</th>
                  <th className="px-3 py-3">Melhor post: painel × Meta agora</th>
                  <th className="px-3 py-3">Stories: no ar · views (Meta) · painel</th>
                  <th className="px-3 py-3 text-right">Seguidores</th>
                </tr>
              </thead>
              <tbody>
                {dados.contas.map(c => {
                  const m = c.melhorPost;
                  const metaViews = m?.metaAgora?.meta?.views;
                  const st = c.stories;
                  const viewsMeta = (st?.itens || []).reduce((t, i) => t + (Number(i.metaAgora?.meta?.views ?? i.metaAgora?.meta?.impressions ?? i.metaAgora?.meta?.reach) || 0), 0);
                  return (
                    <tr key={c.id} className="border-b last:border-0 align-top">
                      <td className="px-4 py-3">
                        <p className="font-semibold">@{c.username}</p>
                        <p className={cn('text-[11px]', c.conectada ? 'text-muted-foreground' : 'text-destructive')}>{c.erro || (c.conectada ? `${c.posts?.lidosHoje ?? 0} posts lidos hoje` : 'não conectada')}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold tabular">{n(c.posts?.viewsGanhasHoje)}</td>
                      <td className="px-3 py-3">
                        {m ? (
                          <>
                            <p className="font-mono tabular">
                              {n(m.viewsUsadas)} × <span className={cn(metaViews != null && Math.abs(metaViews - m.viewsUsadas) > Math.max(50, m.viewsUsadas * 0.05) ? 'text-destructive' : 'text-success')}>{n(metaViews)}</span>
                              <span className="text-muted-foreground"> · ganho {n(m.ganhoCalculado)}</span>
                            </p>
                            <p className="text-[11px] text-muted-foreground">publicado {hora(m.publicadoEm)}{m.publicadoHoje ? ' (hoje)' : ''}{m.metaAgora?.recusas?.length ? ` · Meta recusou: ${m.metaAgora.recusas[0]}` : ''}</p>
                          </>
                        ) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-3 py-3">
                        {st?.erroNaLista ? <span className="text-destructive">{st.erroNaLista}</span> : st ? (
                          <p className="font-mono tabular">{st.noArAgora} · {n(viewsMeta)} · <span className={cn(viewsMeta && !st.viewsCalculadasHoje ? 'text-destructive' : '')}>{n(st.viewsCalculadasHoje)}</span></p>
                        ) : '—'}
                        {st?.itens?.find(i => !i.metaAgora?.pedido) && <p className="text-[11px] text-destructive">Meta recusou: {st.itens.find(i => !i.metaAgora?.pedido).metaAgora.recusas.slice(-1)[0]}</p>}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <p className="font-mono tabular">{n(c.seguidores?.agora)}</p>
                        <p className="text-[11px] text-muted-foreground">{c.seguidores?.base ? `${c.seguidores.base.dia}: ${n(c.seguidores.base.seguidores)}` : 'sem base'}</p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <Card className="space-y-2 p-4">
            <p className="font-semibold">Relatório completo</p>
            <pre className="max-h-[480px] overflow-auto rounded-xl border bg-surface-2/50 p-3 text-[11.5px] leading-relaxed whitespace-pre-wrap">{texto}</pre>
          </Card>
        </>
      )}
    </div>
  );
}
