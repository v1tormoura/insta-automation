import { useCallback, useEffect, useState } from 'react';
import api from '../services/api';

function IcoCopy() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>; }

/**
 * Conectar pelo Facebook / Business Manager.
 *
 * Dois jeitos, o mesmo resultado — todas as contas do Instagram ligadas às
 * Páginas entram de uma vez:
 *
 *   Entrar com o Facebook              o perfil do Facebook autoriza uma vez;
 *                                      vale 60 dias. O recomendado: conta
 *                                      criada no Instagram e ligada a esse
 *                                      Facebook aparece sozinha.
 *   Token do usuário do sistema do BM  colado aqui; não vence, mas cada Página
 *                                      nova precisa ser dada a ele no BM.
 *
 * As conexões ficam guardadas: o servidor procura contas novas sozinho a cada
 * 15 minutos, e "Buscar contas novas" faz isso na hora.
 */

const rotuloTipo = t => (t === 'sistema' ? 'Usuário do sistema (BM)' : 'Perfil do Facebook');

function quando(data) {
  if (!data) return '';
  try { return new Date(data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}

function validade(expiraEm) {
  if (!expiraEm) return 'não vence';
  const dias = Math.ceil((new Date(expiraEm) - Date.now()) / 86_400_000);
  if (dias <= 0) return 'vencido — conecte de novo';
  return `vale mais ${dias} dia${dias > 1 ? 's' : ''}`;
}

const estilo = {
  rotulo: { fontSize: 'var(--mf-t-micro)', fontWeight: 700, color: 'var(--mf-text-3)', letterSpacing: .5, textTransform: 'uppercase', display: 'block', marginBottom: 7 },
  texto: { fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', lineHeight: 1.7 },
  caixa: { border: '1px solid var(--mf-border)', borderRadius: 'var(--mf-r-md)', background: 'var(--mf-surface-1)' },
};

function Aba({ ativa, onClick, disabled, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} role="tab" aria-selected={ativa}
      style={{
        flex: 1, minWidth: 0, padding: '9px 10px', borderRadius: 'var(--mf-r-md)', cursor: 'pointer',
        fontSize: 'var(--mf-t-xs)', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        border: '1px solid ' + (ativa ? 'color-mix(in oklch, var(--mf-primary-500) 55%, transparent)' : 'transparent'),
        background: ativa ? 'color-mix(in oklch, var(--mf-primary-500) 16%, var(--mf-surface-2))' : 'transparent',
        color: ativa ? 'var(--mf-text)' : 'var(--mf-text-3)',
      }}>
      {children}
    </button>
  );
}

/** O que aconteceu na última ação: contas novas, atualizadas, ignoradas, Páginas sem Instagram. */
function Resumo({ resumo }) {
  if (!resumo) return null;
  const { conectadas = [], atualizadas = [], ignoradas = [], semInstagram = [], avisos = [] } = resumo;
  const nada = !conectadas.length && !atualizadas.length;
  return (
    <div role="status" style={{ ...estilo.caixa, padding: '12px 14px', marginTop: 14,
      borderColor: nada ? 'color-mix(in oklch, var(--mf-warning-500) 40%, transparent)' : 'color-mix(in oklch, var(--mf-success-500) 40%, transparent)' }}>
      <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: nada ? 'var(--mf-warning-500)' : 'var(--mf-success-500)' }}>
        {nada ? 'Nenhuma conta do Instagram encontrada' : `${conectadas.length} nova${conectadas.length === 1 ? '' : 's'} · ${atualizadas.length} atualizada${atualizadas.length === 1 ? '' : 's'}`}
      </div>
      {conectadas.length > 0 && <div style={{ ...estilo.texto, marginTop: 4 }}>Entraram: {conectadas.map(u => '@' + u).join(', ')}</div>}
      {ignoradas.length > 0 && (
        <div style={{ ...estilo.texto, marginTop: 6, color: 'var(--mf-danger-500)' }}>
          {ignoradas.map(i => <div key={i.username}>@{i.username} — {i.motivo}</div>)}
        </div>
      )}
      {semInstagram.length > 0 && (
        <div style={{ ...estilo.texto, marginTop: 6, color: 'var(--mf-text-3)' }}>
          Páginas sem conta do Instagram (ligada ou liberada): {semInstagram.join(', ')}
        </div>
      )}
      {avisos.map(a => <div key={a} style={{ ...estilo.texto, marginTop: 6, color: 'var(--mf-warning-500)' }}>{a}</div>)}
      {nada && !semInstagram.length && (
        <div style={{ ...estilo.texto, marginTop: 6 }}>
          Confira se cada conta do Instagram está ligada a uma Página e se o perfil/usuário do sistema tem acesso a essas Páginas no BM.
        </div>
      )}
    </div>
  );
}

/** O app que a janela abre escolhido: o da tela de Contas, senão o padrão — desde que sirva para o Facebook. */
function appInicial(apps, preferido) {
  const servem = apps.filter(a => a.temAppDoFacebook);
  return (servem.find(a => a.id === preferido) || servem.find(a => a.isDefault) || servem[0] || null)?.id || '';
}

export default function ConectarPeloBM({ aberto, aoFechar, aoConectar, apps = [], metaAppIdPreferido = null }) {
  const [aba, setAba] = useState('unificado');
  const [metaAppId, setMetaAppId] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [conexoes, setConexoes] = useState([]);
  const [token, setToken] = useState('');
  const [previa, setPrevia] = useState(null);
  const [escolhidas, setEscolhidas] = useState(() => new Set());
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');
  const [resumo, setResumo] = useState(null);
  const [urlParaCopiar, setUrlParaCopiar] = useState('');
  const [urlCopiada, setUrlCopiada] = useState(false);
  const [urlDeRetorno, setUrlDeRetorno] = useState('');

  const carregarConexoes = useCallback(() => {
    api.get('/oauth/facebook/conexoes').then(r => setConexoes(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!aberto) return;
    setAba('unificado'); setErro(''); setResumo(null);
    setUrlParaCopiar(''); setUrlCopiada(false); setUrlDeRetorno('');
    carregarConexoes();
    api.get('/meta-apps/config').then(r => setRedirectUri(r.data?.redirectUri || '')).catch(() => {});
  }, [aberto, carregarConexoes]);

  /* Ao abrir (ou quando a lista de apps chega), escolhe o app inicial. */
  useEffect(() => {
    if (aberto) setMetaAppId(atual => (apps.some(a => a.id === atual && a.temAppDoFacebook) ? atual : appInicial(apps, metaAppIdPreferido)));
  }, [aberto, apps, metaAppIdPreferido]);

  useEffect(() => {
    if (!aberto) return undefined;
    const esc = e => { if (e.key === 'Escape' && !ocupado) aoFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aberto, ocupado, aoFechar]);

  if (!aberto) return null;

  const falhou = e => setErro(e.response?.data?.error || e.message || 'Falha ao falar com a Meta');
  const unificado = aba === 'unificado';
  const paramsDeAutorizacao = {
    ...(metaAppId ? { metaAppId } : {}),
    ...(unificado ? { modo: 'unificado' } : {}),
  };

  function trocarAba(novaAba) {
    setAba(novaAba);
    setErro('');
    setUrlParaCopiar('');
    setUrlCopiada(false);
    setUrlDeRetorno('');
  }

  async function entrarComFacebook() {
    setErro(''); setOcupado('login');
    try {
      const r = await api.get('/oauth/facebook/url', { params: paramsDeAutorizacao });
      if (r.data?.aviso) { setErro(r.data.aviso); setOcupado(''); return; }
      window.location.assign(r.data.url);
    } catch (e) { falhou(e); setOcupado(''); }
  }

  /* Pra quem autoriza num navegador isolado (AdsPower, Multilogin…), que não
     é este — o mesmo caminho que o fluxo clássico já tem, só que pro Login
     do Facebook: copia a URL, autoriza lá, cola a URL de retorno aqui. O
     backend já aceita os dois (o `alvo` vem no `state`, assinado). */
  async function copiarUrlDeLogin() {
    setErro(''); setOcupado('login'); setUrlCopiada(false);
    try {
      const r = await api.get('/oauth/facebook/url', { params: paramsDeAutorizacao });
      if (r.data?.aviso) { setErro(r.data.aviso); setOcupado(''); return; }
      setUrlParaCopiar(r.data.url);
      try { await navigator.clipboard.writeText(r.data.url); setUrlCopiada(true); setTimeout(() => setUrlCopiada(false), 2500); } catch { /* copia manual pelo campo */ }
    } catch (e) { falhou(e); } finally { setOcupado(''); }
  }

  async function concluirComUrlDeRetorno() {
    if (!urlDeRetorno.trim()) return;
    setErro(''); setOcupado('retorno');
    try {
      const state = new URL(urlDeRetorno.trim()).searchParams.get('state');
      if (!state) throw new Error('A URL não tem o `state` da autorização. Cole a URL inteira depois de autorizar.');
      const r = await api.post(`/oauth/connect/${state}`, { pastedUrl: urlDeRetorno.trim() });
      setResumo(r.data?.resumo || null);
      setUrlParaCopiar(''); setUrlDeRetorno('');
      if (aoConectar) aoConectar(r.data?.message || '');
      carregarConexoes();
    } catch (e) { falhou(e); } finally { setOcupado(''); }
  }

  async function buscarPrevia() {
    setErro(''); setResumo(null); setPrevia(null); setOcupado('previa');
    try {
      const r = await api.post('/oauth/facebook/previa', { token, ...(metaAppId ? { metaAppId } : {}) });
      setPrevia(r.data);
      setEscolhidas(new Set((r.data?.contas || []).map(c => c.igUserId)));
    } catch (e) { falhou(e); } finally { setOcupado(''); }
  }

  async function conectarEscolhidas() {
    setErro(''); setOcupado('conectar');
    try {
      const r = await api.post('/oauth/facebook/conectar', { token, igIds: [...escolhidas], ...(metaAppId ? { metaAppId } : {}) });
      setResumo(r.data?.resumo || null);
      setPrevia(null); setToken('');
      carregarConexoes();
      aoConectar?.(r.data?.message || '');
    } catch (e) { falhou(e); } finally { setOcupado(''); }
  }

  async function buscarNovas(conexaoId = null) {
    setErro(''); setResumo(null); setOcupado(conexaoId ? `buscar:${conexaoId}` : 'buscar');
    try {
      const r = await api.post('/oauth/facebook/buscar', {}, { params: conexaoId ? { conexao: conexaoId } : {} });
      setResumo(r.data?.resumo || null);
      carregarConexoes();
      aoConectar?.(r.data?.message || '');
    } catch (e) { falhou(e); } finally { setOcupado(''); }
  }

  async function esquecer(c) {
    if (!window.confirm(`Esquecer a conexão "${c.nome || rotuloTipo(c.tipo)}"? As contas continuam conectadas; só deixa de buscar contas novas por ela.`)) return;
    try { await api.delete(`/oauth/facebook/conexoes/${c.id}`); carregarConexoes(); } catch (e) { falhou(e); }
  }

  const alternar = id => setEscolhidas(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !ocupado) aoFechar(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="bm-titulo"
        style={{ width: 'min(640px,100%)', maxHeight: 'min(88vh, 900px)', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h3 id="bm-titulo" style={{ margin: 0, fontSize: 'var(--mf-t-h2)', fontWeight: 800 }}>Conectar com Login Unificado</h3>
            <div style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', marginTop: 4 }}>
              Autorize suas contas profissionais pela Meta. O mesmo fluxo aceita configurações clássicas do Facebook / BM.
            </div>
          </div>
          <button onClick={aoFechar} aria-label="Fechar" disabled={!!ocupado}
            style={{ background: 'none', border: 'none', color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-h1)', cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>

        {/* Qual app da Meta faz a conexão. Cada app tem a própria lista de
            endereços de retorno no Login do Facebook — o escolhido aqui é o
            que precisa ter o endereço do painel cadastrado. */}
        <div style={{ marginTop: 16 }}>
          <label htmlFor="bm-app" style={estilo.rotulo}>App da Meta usado na conexão</label>
          {apps.length ? (
            <select id="bm-app" value={metaAppId} disabled={!!ocupado}
              onChange={e => { setMetaAppId(e.target.value); setPrevia(null); setErro(''); setUrlParaCopiar(''); setUrlDeRetorno(''); setUrlCopiada(false); }}
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 'var(--mf-r-md)',
                border: '1px solid var(--mf-border)', background: 'var(--mf-surface-2)', color: 'var(--mf-text)', fontSize: 'var(--mf-t-sm)' }}>
              {!metaAppId && <option value="">Nenhum app pronto para o Facebook</option>}
              {apps.map(a => (
                <option key={a.id} value={a.id} disabled={!a.temAppDoFacebook}>
                  {a.name}{a.isDefault ? ' (padrão)' : ''}{a.fbAppId ? ` — ID ${a.fbAppId}` : ' — falta o ID e a chave do app da Meta'}
                </option>
              ))}
            </select>
          ) : (
            <div style={{ ...estilo.texto, color: 'var(--mf-warning-500)' }}>Nenhum App Meta cadastrado — cadastre na página API Meta.</div>
          )}
          {metaAppId && redirectUri && (
            <div style={{ ...estilo.texto, fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginTop: 6 }}>
              No painel da Meta, salve <code style={{ fontFamily: 'var(--mf-mono)', color: 'var(--mf-text-2)' }}>{redirectUri}</code> como URL de retorno da configuração de Login Unificado deste app.
            </div>
          )}
        </div>

        <div role="tablist" style={{ display: 'flex', gap: 6, padding: 4, margin: '14px 0 14px', ...estilo.caixa, background: 'var(--mf-surface-2)' }}>
          <Aba ativa={unificado} disabled={!!ocupado} onClick={() => trocarAba('unificado')}>Login Unificado</Aba>
          <Aba ativa={aba === 'facebook'} disabled={!!ocupado} onClick={() => trocarAba('facebook')}>Facebook / BM</Aba>
          <Aba ativa={aba === 'token'} disabled={!!ocupado} onClick={() => trocarAba('token')}>Token do BM</Aba>
        </div>

        {aba === 'token' ? (
          <div>
            <p style={{ ...estilo.texto, margin: '0 0 12px' }}>
              No BM: <strong>Configurações do negócio → Usuários do sistema</strong> → escolha o usuário →
              <strong> Gerar token</strong>, com este app e todas as permissões do Instagram e de Páginas.
              Esse token <strong>não vence</strong>, mas cada Página nova precisa ser atribuída a esse usuário no BM
              para a conta aparecer aqui.
            </p>
            <label htmlFor="bm-token" style={estilo.rotulo}>Token do usuário do sistema</label>
            <textarea id="bm-token" value={token} onChange={e => { setToken(e.target.value); setPrevia(null); setErro(''); }}
              placeholder="EAA…" rows={3} spellCheck={false} autoComplete="off"
              style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', padding: '9px 12px', borderRadius: 'var(--mf-r-md)',
                border: '1px solid var(--mf-border)', background: 'var(--mf-surface-2)', color: 'var(--mf-text)',
                fontFamily: 'var(--mf-mono)', fontSize: 'var(--mf-t-xs)', outline: 'none', wordBreak: 'break-all' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <button className="btn-primary" onClick={buscarPrevia} disabled={!token.trim() || !!ocupado || !metaAppId}>
                {ocupado === 'previa' ? <span className="mf-spin" /> : null} Buscar contas do BM
              </button>
            </div>

            {previa && (
              <div style={{ marginTop: 16 }}>
                <div style={{ ...estilo.texto, marginBottom: 8 }}>
                  <strong style={{ color: 'var(--mf-text)' }}>{previa.quem?.nome || 'Token'}</strong>
                  {' · '}{rotuloTipo(previa.quem?.tipo)}{' · '}{validade(previa.quem?.expiraEm)}
                </div>
                {(previa.avisos || []).map(a => <div key={a} style={{ ...estilo.texto, color: 'var(--mf-warning-500)', marginBottom: 6 }}>{a}</div>)}
                {previa.contas?.length ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 7 }}>
                      <span style={estilo.rotulo}>{previa.contas.length} conta{previa.contas.length > 1 ? 's' : ''} encontrada{previa.contas.length > 1 ? 's' : ''}</span>
                      <button type="button" className="btn-ghost" style={{ height: 28, padding: '0 10px', fontSize: 'var(--mf-t-nano)' }}
                        onClick={() => setEscolhidas(escolhidas.size === previa.contas.length ? new Set() : new Set(previa.contas.map(c => c.igUserId)))}>
                        {escolhidas.size === previa.contas.length ? 'Desmarcar todas' : 'Marcar todas'}
                      </button>
                    </div>
                    <div style={{ ...estilo.caixa, maxHeight: 280, overflowY: 'auto' }}>
                      {previa.contas.map((c, i) => (
                        <label key={c.igUserId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', cursor: 'pointer',
                          borderTop: i ? '1px solid var(--mf-border)' : 'none', minWidth: 0 }}>
                          <input type="checkbox" checked={escolhidas.has(c.igUserId)} onChange={() => alternar(c.igUserId)} />
                          {c.avatarUrl
                            ? <img src={c.avatarUrl} alt="" width={30} height={30} style={{ borderRadius: '50%', flexShrink: 0, objectFit: 'cover' }} referrerPolicy="no-referrer" />
                            : <span style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--mf-surface-3)', flexShrink: 0 }} />}
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span className="mf-trunc" style={{ display: 'block', fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: 'var(--mf-text)' }}>@{c.username}</span>
                            <span className="mf-trunc" style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)' }}>
                              Página {c.paginaNome}{c.negocioNome ? ` · BM ${c.negocioNome}` : ''}{c.followers != null ? ` · ${Number(c.followers).toLocaleString('pt-BR')} seguidores` : ''}
                            </span>
                          </span>
                          {c.jaConectada && <span style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 700, color: 'var(--mf-text-3)', whiteSpace: 'nowrap' }}>já no painel</span>}
                        </label>
                      ))}
                    </div>
                    {previa.semInstagram?.length > 0 && (
                      <div style={{ ...estilo.texto, color: 'var(--mf-text-3)', marginTop: 8 }}>
                        Páginas sem conta do Instagram (ligada ou liberada): {previa.semInstagram.join(', ')}
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                      <button className="btn-primary" onClick={conectarEscolhidas} disabled={!escolhidas.size || !!ocupado}>
                        {ocupado === 'conectar' ? <span className="mf-spin" /> : null} Conectar {escolhidas.size} conta{escolhidas.size === 1 ? '' : 's'}
                      </button>
                    </div>
                  </>
                ) : (
                  <Resumo resumo={{ semInstagram: previa.semInstagram || [] }} />
                )}
              </div>
            )}
          </div>
        ) : (
          <div>
            <p style={{ ...estilo.texto, margin: '0 0 12px' }}>
              {unificado
                ? <>Use o Config ID de uma configuração com o selo <strong>Instagram Login Compatible</strong>. Na Meta, escolha Instagram ou Facebook e selecione as contas profissionais que quer compartilhar.</>
                : <>Entre com seu perfil do Facebook e selecione as Páginas vinculadas às contas profissionais que quer conectar.</>}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-ghost" onClick={copiarUrlDeLogin} disabled={!!ocupado || !metaAppId}>
                {ocupado === 'login' && !urlParaCopiar ? <span className="mf-spin" /> : <IcoCopy />} {urlCopiada ? 'URL copiada!' : 'Copiar URL (perfil isolado)'}
              </button>
              <button className="btn-primary" onClick={entrarComFacebook} disabled={!!ocupado || !metaAppId}>
                {ocupado === 'login' ? <span className="mf-spin" /> : null} Autorizar na Meta
              </button>
            </div>

            {urlParaCopiar && (
              <div style={{ ...estilo.caixa, padding: 14, marginTop: 14 }}>
                <label style={estilo.rotulo}>1. Cole esta URL no navegador isolado (AdsPower, Multilogin…) e autorize</label>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <div style={{ flex: 1, background: 'var(--mf-surface-2)', border: '1px solid var(--mf-border)', borderRadius: 'var(--mf-r-md)', padding: '8px 12px', fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {urlParaCopiar}
                  </div>
                  <button type="button" className="btn-ghost" onClick={() => { navigator.clipboard.writeText(urlParaCopiar).catch(() => {}); setUrlCopiada(true); setTimeout(() => setUrlCopiada(false), 2500); }}>
                    <IcoCopy /> {urlCopiada ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
                <label htmlFor="bm-retorno" style={estilo.rotulo}>2. Depois de autorizar, cole aqui a URL de retorno (a da barra de endereços)</label>
                <textarea id="bm-retorno" value={urlDeRetorno} onChange={e => { setUrlDeRetorno(e.target.value); setErro(''); }}
                  placeholder="https://instaflow.pro/oauth-callback?code=...&state=..." rows={2} spellCheck={false} autoComplete="off"
                  style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', padding: '9px 12px', borderRadius: 'var(--mf-r-md)',
                    border: '1px solid var(--mf-border)', background: 'var(--mf-surface-2)', color: 'var(--mf-text)',
                    fontFamily: 'var(--mf-mono)', fontSize: 'var(--mf-t-xs)', outline: 'none', wordBreak: 'break-all', marginBottom: 10 }} />
                <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginBottom: 10 }}>
                  O navegador isolado não alcança este servidor — por isso precisa colar a URL de retorno à mão.
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button className="btn-primary" onClick={concluirComUrlDeRetorno} disabled={!urlDeRetorno.trim() || !!ocupado}>
                    {ocupado === 'retorno' ? <span className="mf-spin" /> : null} Concluir conexão
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {erro && <div role="alert" style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-danger-500)', marginTop: 12, lineHeight: 1.6 }}>{erro}</div>}
        <Resumo resumo={resumo} />

        {conexoes.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
              <span style={{ ...estilo.rotulo, marginBottom: 0 }}>Conexões guardadas</span>
              <button className="btn-ghost" onClick={() => buscarNovas()} disabled={!!ocupado} style={{ height: 30, padding: '0 12px', fontSize: 'var(--mf-t-nano)' }}>
                {ocupado === 'buscar' ? <span className="mf-spin" /> : null} Buscar contas novas em todas
              </button>
            </div>
            <div style={estilo.caixa}>
              {conexoes.map((c, i) => (
                <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderTop: i ? '1px solid var(--mf-border)' : 'none', flexWrap: 'wrap' }}>
                  <span style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <span className="mf-trunc" style={{ display: 'block', fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: 'var(--mf-text)' }}>{c.nome || rotuloTipo(c.tipo)}</span>
                    <span style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: c.ultimoErro ? 'var(--mf-danger-500)' : 'var(--mf-text-3)' }}>
                      {rotuloTipo(c.tipo)}{c.appNome ? ` · app ${c.appNome}` : ''} · {c.contas} conta{c.contas === 1 ? '' : 's'} · {validade(c.expiraEm)}
                      {c.ultimaBusca ? ` · última busca ${quando(c.ultimaBusca)}` : ''}
                      {c.ultimoErro ? ` · ${c.ultimoErro}` : ''}
                    </span>
                  </span>
                  <button className="btn-ghost" onClick={() => buscarNovas(c.id)} disabled={!!ocupado} style={{ height: 30, padding: '0 10px', fontSize: 'var(--mf-t-nano)' }}>
                    {ocupado === `buscar:${c.id}` ? <span className="mf-spin" /> : null} Buscar novas
                  </button>
                  <button className="btn-ghost" onClick={() => esquecer(c)} disabled={!!ocupado} style={{ height: 30, padding: '0 10px', fontSize: 'var(--mf-t-nano)' }}>
                    Esquecer
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <details style={{ marginTop: 18 }}>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--mf-t-xs)', fontWeight: 700, color: 'var(--mf-text-2)' }}>Antes de conectar: o que precisa estar pronto no BM</summary>
          <ol style={{ ...estilo.texto, margin: '10px 0 0', paddingLeft: 18 }}>
            <li>Cada conta do Instagram é <strong>profissional</strong> (Criador ou Empresa) e está ligada a uma <strong>Página</strong> — uma Página por conta.</li>
            <li>As Páginas e as contas do Instagram estão no BM (Configurações do negócio → Contas).</li>
            <li>O app da Meta está no mesmo BM (Contas → Apps) e cadastrado na página API Meta com o ID e a chave do app da Meta.</li>
            <li>Quem conecta (seu perfil ou o usuário do sistema) tem acesso às Páginas e às contas do Instagram.</li>
          </ol>
        </details>
      </div>
    </div>
  );
}
