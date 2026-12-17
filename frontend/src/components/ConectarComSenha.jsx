import { useEffect, useState } from 'react';
import api from '../services/api';

/**
 * Conectar uma conta por senha (instagrapi) — ao lado da API oficial, nunca
 * no lugar dela. Entra com usuário e senha, como o app; o Instagram pode
 * pedir um segundo passo (dois fatores, ou um código por e-mail/SMS), que
 * esta janela também resolve.
 *
 * Fica mais exposta a bloqueio do Instagram do que conectar pela API oficial
 * (Facebook/BM ou Instagram Login) — por isso é um caminho à parte, nunca o
 * padrão.
 */

const estilo = {
  rotulo: { fontSize: 'var(--mf-t-micro)', fontWeight: 700, color: 'var(--mf-text-3)', letterSpacing: .5, textTransform: 'uppercase', display: 'block', marginBottom: 7 },
  texto: { fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', lineHeight: 1.7 },
  campo: {
    width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 'var(--mf-r-md)',
    border: '1px solid var(--mf-border)', background: 'var(--mf-surface-2)', color: 'var(--mf-text)',
    fontSize: 'var(--mf-t-sm)', outline: 'none',
  },
};

const estadoInicial = conta => ({
  etapa: 'form', accountId: conta?.id || null, username: conta?.username || '', password: '', proxy: '', codigo: '', via: '',
});

/** `conta` identifica uma RECONEXÃO (sessão vencida, senha trocada) — sem ela, cria uma conta nova. */
export default function ConectarComSenha({ aberto, aoFechar, aoConectar, conta = null }) {
  const [estado, setEstado] = useState(() => estadoInicial(conta));
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [mostrarProxy, setMostrarProxy] = useState(false);

  useEffect(() => {
    if (aberto) { setEstado(estadoInicial(conta)); setErro(''); setOcupado(false); setMostrarProxy(false); }
  }, [aberto, conta]);

  useEffect(() => {
    if (!aberto) return undefined;
    const esc = e => { if (e.key === 'Escape' && !ocupado) aoFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aberto, ocupado, aoFechar]);

  if (!aberto) return null;

  const falhou = e => setErro(e.response?.data?.error || e.message || 'Falha ao falar com o Instagram');

  async function entrar() {
    if (!estado.username.trim() || !estado.password) return;
    setErro(''); setOcupado(true);
    try {
      const r = await api.post('/instagrapi/login', {
        username: estado.username.trim(), password: estado.password,
        ...(estado.proxy.trim() ? { proxy: estado.proxy.trim() } : {}),
        ...(conta?.id ? { accountId: conta.id } : {}),
      });
      tratarResposta(r.data);
    } catch (e) { falhou(e); } finally { setOcupado(false); }
  }

  async function enviarCodigo() {
    if (!estado.codigo.trim()) return;
    setErro(''); setOcupado(true);
    try {
      const r = await api.post('/instagrapi/codigo', { accountId: estado.accountId, code: estado.codigo.trim() });
      tratarResposta(r.data);
    } catch (e) { falhou(e); } finally { setOcupado(false); }
  }

  function tratarResposta(r) {
    if (r.status === 'ok') {
      aoConectar?.(`@${r.account.username} conectada por senha`);
      aoFechar();
      return;
    }
    if (r.status === 'two_factor' || r.status === 'challenge') {
      if (r.codigoErrado) setErro('Código incorreto — confira e tente de novo.');
      setEstado(e => ({ ...e, etapa: r.status, accountId: r.account?.id || e.accountId, via: r.via || '', codigo: '' }));
      return;
    }
    setErro('O Instagram não respondeu como esperado. Tente de novo.');
  }

  const titulo = estado.etapa === 'two_factor' ? 'Código de dois fatores'
    : estado.etapa === 'challenge' ? 'Código de verificação'
    : conta ? `Reconectar @${conta.username} com senha`
    : 'Conectar com usuário e senha';

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !ocupado) aoFechar(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="senha-titulo" style={{ width: 'min(460px,100%)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h3 id="senha-titulo" style={{ margin: 0, fontSize: 'var(--mf-t-h2)', fontWeight: 800 }}>{titulo}</h3>
            {estado.etapa === 'form' && (
              <div style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', marginTop: 4 }}>
                Como no app — mais exposta a bloqueio do que conectar pela API oficial
              </div>
            )}
          </div>
          <button onClick={aoFechar} aria-label="Fechar" disabled={ocupado}
            style={{ background: 'none', border: 'none', color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-h1)', cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>

        {estado.etapa === 'form' ? (
          <div style={{ marginTop: 16 }}>
            <label htmlFor="senha-user" style={estilo.rotulo}>Usuário do Instagram</label>
            <input id="senha-user" value={estado.username} autoComplete="username" disabled={!!conta}
              onChange={e => setEstado(s => ({ ...s, username: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter' && !ocupado) entrar(); }}
              placeholder="seu_usuario" style={{ ...estilo.campo, marginBottom: 12, ...(conta ? { opacity: .6 } : {}) }} />

            <label htmlFor="senha-pass" style={estilo.rotulo}>Senha</label>
            <input id="senha-pass" type="password" value={estado.password} autoComplete="current-password"
              onChange={e => setEstado(s => ({ ...s, password: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter' && !ocupado) entrar(); }}
              placeholder="••••••••" style={estilo.campo} />

            {mostrarProxy ? (
              <div style={{ marginTop: 12 }}>
                <label htmlFor="senha-proxy" style={estilo.rotulo}>Proxy (opcional)</label>
                <input id="senha-proxy" value={estado.proxy} spellCheck={false} autoComplete="off"
                  onChange={e => setEstado(s => ({ ...s, proxy: e.target.value }))}
                  placeholder="host:porta:usuário:senha, ou uma URL" style={{ ...estilo.campo, fontFamily: 'var(--mf-mono)', fontSize: 'var(--mf-t-xs)' }} />
                <p style={{ ...estilo.texto, fontSize: 'var(--mf-t-nano)', margin: '6px 0 0' }}>
                  Cole do jeito que o provedor deu — <code>host:porta</code>, <code>host:porta:usuário:senha</code> ou uma URL (<code>http://</code>, <code>https://</code>, <code>socks5://</code>). O sistema reconhece o formato sozinho.
                </p>
              </div>
            ) : (
              <button type="button" onClick={() => setMostrarProxy(true)}
                style={{ background: 'none', border: 'none', color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-nano)', marginTop: 10, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                Usar um proxy para esta conta
              </button>
            )}

            {erro && <div role="alert" style={{ ...estilo.texto, color: 'var(--mf-danger-500)', marginTop: 12 }}>{erro}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
              <button className="btn-primary" onClick={entrar} disabled={ocupado || !estado.username.trim() || !estado.password}>
                {ocupado ? <span className="mf-spin" /> : null} Entrar
              </button>
            </div>
          </div>
        ) : (
          <div style={{ marginTop: 16 }}>
            <p style={{ ...estilo.texto, margin: '0 0 12px' }}>
              {estado.etapa === 'two_factor'
                ? 'Abra o app autenticador (ou o SMS) desta conta e cole o código de dois fatores.'
                : `O Instagram mandou um código de verificação por ${estado.via === 'SMS' ? 'SMS' : 'e-mail'}. Cole aqui.`}
            </p>
            <label htmlFor="senha-codigo" style={estilo.rotulo}>Código</label>
            <input id="senha-codigo" value={estado.codigo} inputMode="numeric" autoComplete="one-time-code" autoFocus
              onChange={e => setEstado(s => ({ ...s, codigo: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter' && !ocupado) enviarCodigo(); }}
              placeholder="123456" style={estilo.campo} />

            {erro && <div role="alert" style={{ ...estilo.texto, color: 'var(--mf-danger-500)', marginTop: 12 }}>{erro}</div>}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
              <button className="btn-ghost" onClick={() => setEstado(estadoInicial(conta))} disabled={ocupado}>Recomeçar</button>
              <button className="btn-primary" onClick={enviarCodigo} disabled={ocupado || !estado.codigo.trim()}>
                {ocupado ? <span className="mf-spin" /> : null} Confirmar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
