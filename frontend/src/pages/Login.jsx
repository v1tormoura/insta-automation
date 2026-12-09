import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { setToken, setUsuario } from '../services/auth';
import { Meteors } from '../components/magicui/meteors';
import { BlurFade } from '../components/magicui/blur-fade';
import { AnimatedGradientText } from '../components/magicui/animated-gradient-text';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const LockIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/>
  </svg>
);
const UserIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/>
  </svg>
);
const EyeIcon = ({ open }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {open
      ? <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>
      : <><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></>
    }
  </svg>
);

const FEATURES = [
  { text: 'Suporta 50+ contas simultâneas',    d: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 7a4 4 0 100 8 4 4 0 000-8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75' },
  { text: 'Agendamento inteligente de posts',   d: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01' },
  { text: 'Métricas e insights em tempo real',  d: 'M18 20V10M12 20V4M6 20v-6' },
  { text: 'Online 24/7 no servidor dedicado',   d: 'M3 15a4 4 0 004 4h9a5 5 0 10-4.9-6H7a4 4 0 00-4 4z' },
];

const ease = [0.21, 0.47, 0.32, 0.98];

const ROTULO = { display:'block', color:'var(--mf-text-3)', fontSize: 'var(--mf-t-nano)', fontWeight:700, letterSpacing:'.08em', textTransform:'uppercase', marginBottom:7 };

/** Campo do formulário, com o mesmo desenho dos dois originais (ícone à esquerda, foco com brilho). */
function Campo({ rotulo, icone, direita, ...input }) {
  return (
    <div>
      <label style={ROTULO}>{rotulo}</label>
      <div style={{ position:'relative' }}>
        <span style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', color:'var(--mf-text-3)', pointerEvents:'none', display:'flex' }}>
          {icone}
        </span>
        <input
          {...input}
          style={{
            width:'100%', background:'var(--mf-border-subtle)',
            border:'1px solid var(--border)',
            borderRadius: 'var(--mf-r-md)', padding: direita ? '12px 40px 12px 32px' : '12px 12px 12px 32px',
            color:'var(--mf-text)', fontSize: 'var(--mf-t-body)', outline:'none',
            boxSizing:'border-box', transition:'border-color .18s, box-shadow .18s',
            fontFamily:'var(--font)',
          }}
          onFocus={e => { e.target.style.borderColor='var(--border2)'; e.target.style.boxShadow='var(--glow-sm)'; }}
          onBlur={e  => { e.target.style.borderColor='var(--border)';  e.target.style.boxShadow='none'; }}
        />
        {direita}
      </div>
    </div>
  );
}

const MailIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>
  </svg>
);

/* Cada modo da tela: o selo, o título, o texto, os campos e o botão. Os
   terminados em "Ok" são as telas de confirmação, só com o botão de voltar. */
const MODOS = {
  entrar:     { selo: 'Acesso restrito', titulo: 'Bem-vindo de volta', sub: 'Entre com seu e-mail e senha.',
                botao: 'Entrar', indo: 'Entrando...' },
  cadastro:   { selo: 'Criar conta', titulo: 'Peça seu acesso', sub: 'Depois do cadastro, o administrador aprova o seu acesso.',
                botao: 'Pedir acesso', indo: 'Enviando...' },
  esqueci:    { selo: 'Recuperar senha', titulo: 'Esqueceu a senha?', sub: 'Informe o e-mail do cadastro e enviaremos um link para criar uma senha nova.',
                botao: 'Enviar link', indo: 'Enviando...' },
  redefinir:  { selo: 'Recuperar senha', titulo: 'Crie uma senha nova', sub: 'Escolha a senha que vai usar para entrar.',
                botao: 'Salvar senha', indo: 'Salvando...' },
  cadastroOk: { selo: 'Criar conta', titulo: 'Cadastro enviado',
                sub: 'Recebemos o seu pedido. Assim que o administrador aprovar, é só entrar com o e-mail e a senha que você escolheu.' },
  esqueciOk:  { selo: 'Recuperar senha', titulo: 'Confira seu e-mail',
                sub: 'Se este e-mail tiver cadastro, enviamos um link para criar uma senha nova. Ele vale por 1 hora — confira também o spam.' },
  codigo:     { selo: 'Dois fatores', titulo: 'Código de verificação', sub: 'Abra o app autenticador e digite o código de 6 dígitos. Perdeu o celular? Use um código de reserva.',
                botao: 'Confirmar', indo: 'Conferindo...' },
  redefinirOk: { selo: 'Recuperar senha', titulo: 'Senha alterada', sub: 'Pronto! Entre com a senha nova.' },
};

const modoDaRota = caminho => (caminho === '/cadastro' ? 'cadastro' : caminho === '/redefinir-senha' ? 'redefinir' : 'entrar');

export default function Login() {
  const location = useLocation();
  const [modo, setModo] = useState(() => modoDaRota(location.pathname));
  const [nome,     setNome]     = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirma, setConfirma] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showConfirma, setShowConfirma] = useState(false);
  const [error,    setError]    = useState('');
  const [loading,  setLoading]  = useState(false);
  const [recuperacao, setRecuperacao] = useState(false);
  const [desafio, setDesafio] = useState('');
  const [codigoApp, setCodigoApp] = useState('');
  const navigate = useNavigate();
  const codigo = new URLSearchParams(location.search).get('codigo') || '';

  /* "Esqueci minha senha" só aparece se o servidor consegue mandar e-mail. */
  useEffect(() => {
    fetch(`${API}/auth/opcoes`).then(r => r.json()).then(d => setRecuperacao(!!d.recuperacaoPorEmail)).catch(() => {});
  }, []);

  function trocar(para) {
    setModo(para);
    setError('');
    setPassword('');
    setConfirma('');
    setCodigoApp('');
    setDesafio('');
    const rota = para === 'cadastro' ? '/cadastro' : '/login';
    if (location.pathname !== rota) navigate(rota, { replace: true });
  }

  const comConfirmacao = modo === 'cadastro' || modo === 'redefinir';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (comConfirmacao && password !== confirma) { setError('As senhas não conferem.'); return; }
    const pedido = {
      entrar:    ['login',     { username, password }],
      cadastro:  ['cadastro',  { nome, email: username, senha: password }],
      esqueci:   ['esqueci',   { email: username }],
      redefinir: ['redefinir', { codigo, senha: password }],
      codigo:    ['2fa',       { desafio, codigo: codigoApp }],
    }[modo];
    setLoading(true);
    try {
      const res  = await fetch(`${API}/auth/${pedido[0]}`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(pedido[1]),
      });
      const data = await res.json();
      if (!res.ok) {
        // O desafio dura 5 min: vencido, volta para a senha.
        if (data.code === 'DESAFIO_EXPIRADO') { trocar('entrar'); }
        setError(data.error || 'Não foi possível concluir');
        return;
      }
      if (data.precisa2fa) { setDesafio(data.desafio); setCodigoApp(''); setModo('codigo'); return; }
      if (modo !== 'entrar' && modo !== 'codigo') { setModo(`${modo}Ok`); return; }
      setToken(data.token);
      setUsuario(data.usuario);
      navigate('/');
    } catch {
      setError('Servidor inacessível');
    } finally {
      setLoading(false);
    }
  }

  const texto = MODOS[modo] || MODOS.entrar;
  const confirmacao = modo.endsWith('Ok');
  const olho = (aberto, alternar) => (
    <button type="button" onClick={alternar} aria-label={aberto ? 'Esconder senha' : 'Mostrar senha'} style={{
      position:'absolute', right:10, top:'50%', transform:'translateY(-50%)',
      background:'none', border:'none', cursor:'pointer', color:'var(--mf-text-3)', display:'flex', padding:4,
    }}>
      <EyeIcon open={aberto} />
    </button>
  );
  const link = { background:'none', border:'none', padding:0, cursor:'pointer', color:'var(--mf-mod, var(--mf-accent-500))', fontWeight:600, fontSize:'inherit', fontFamily:'var(--font)' };

  return (
    <div data-mf style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      background: 'var(--bg)', fontFamily: 'var(--font)',
      padding: 16, boxSizing: 'border-box',
      position: 'relative', overflow: 'hidden',
    }}>
      {/* Background grid */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        backgroundImage: 'linear-gradient(color-mix(in oklch, var(--mf-mod-contas) 3%, transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in oklch, var(--mf-mod-contas) 3%, transparent) 1px,transparent 1px)',
        backgroundSize: '48px 48px',
      }} />
      {/* Ambient blobs */}
      <div style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        <div style={{ position:'absolute', width:560, height:560, left:'50%', top:'50%', transform:'translate(-60%,-55%)', background:'radial-gradient(circle,color-mix(in oklch, var(--mf-mod-contas) 10%, transparent),transparent 68%)', borderRadius: 'var(--mf-r-full)', filter:'blur(40px)' }} />
        <div style={{ position:'absolute', width:400, height:400, right:'-100px', bottom:'-80px', background:'radial-gradient(circle,color-mix(in oklch, var(--mf-primary-500) 7%, transparent),transparent 70%)', borderRadius: 'var(--mf-r-full)', filter:'blur(40px)' }} />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24, scale: .98 }}
        animate={{ opacity: 1, y: 0,  scale: 1   }}
        transition={{ duration: .55, ease }}
        style={{
          position: 'relative', zIndex: 1,
          display: 'flex', width: '100%', maxWidth: 860,
          background: 'var(--mf-surface-1)',
          border: '1px solid var(--mf-border)',
          borderRadius: 'var(--mf-r-xl)', overflow: 'hidden',
          boxShadow: '0 32px 80px rgba(0,0,0,.65), 0 0 0 1px color-mix(in oklch, var(--mf-mod-contas) 4%, transparent) inset',
          backdropFilter: 'blur(24px)',
        }}
      >
        {/* Brand panel */}
        <div className="login-brand-panel" style={{
          width: '42%', position: 'relative', overflow: 'hidden',
          background: 'color-mix(in oklch, var(--mf-mod-contas) 3%, transparent)',
          borderRight: '1px solid var(--mf-border)',
          display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
          padding: '48px 32px', boxSizing: 'border-box',
        }}>
          <Meteors number={14} />

          <div style={{ position: 'relative', zIndex: 1 }}>
            <BlurFade delay={0.1}>
              <div style={{ marginBottom:36 }}>
                <img src="/nexora-wordmark-completo.png?v=1" alt="Nexora — Automation Platform" style={{ height:52, width:'auto', objectFit:'contain' }} />
              </div>
            </BlurFade>

            <BlurFade delay={0.2}>
              <AnimatedGradientText className="block mb-2" style={{ display:'block', marginBottom:8 }}>
                <span style={{ fontSize: 'var(--mf-t-sm)', fontWeight:600, letterSpacing:'.04em' }}>INSTAGRAM AUTOMATION</span>
              </AnimatedGradientText>
              <h2 style={{ color:'var(--mf-text)', fontSize: 'var(--mf-t-h1)', fontWeight:800, margin:'0 0 10px', lineHeight:1.25, letterSpacing:'-.4px' }}>
                Automatize seu Instagram<br/>em escala.
              </h2>
              <p style={{ color:'var(--mf-text-2)', fontSize: 'var(--mf-t-sm)', margin:'0 0 32px', lineHeight:1.7 }}>
                Gerencie dezenas de contas, agende publicações e acompanhe métricas em tempo real.
              </p>
            </BlurFade>

            <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
              {FEATURES.map(({ text, d }, i) => (
                <BlurFade key={text} delay={0.28 + i * 0.07} inView>
                  <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                    <div style={{
                      width:30, height:30,
                      background:'color-mix(in oklch, var(--mf-mod-contas) 7%, transparent)',
                      border:'1px solid color-mix(in oklch, var(--mf-mod-contas) 14%, transparent)',
                      borderRadius: 'var(--mf-r-sm)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
                    }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--mf-mod, var(--mf-accent-500))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d={d}/>
                      </svg>
                    </div>
                    <span style={{ color:'var(--mf-text-2)', fontSize: 'var(--mf-t-sm)' }}>{text}</span>
                  </div>
                </BlurFade>
              ))}
            </div>
          </div>

          <BlurFade delay={0.6} style={{ position:'relative', zIndex:1 }}>
            <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:24 }}>
              <div style={{ width:6, height:6, background:'var(--mf-success-500)', borderRadius: 'var(--mf-r-full)', boxShadow:'0 0 7px var(--mf-success-500)' }} />
              <span style={{ color:'var(--mf-text-3)', fontSize: 'var(--mf-t-micro)' }}>Todos os sistemas operacionais</span>
            </div>
          </BlurFade>
        </div>

        {/* Form panel */}
        <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', padding:'clamp(24px, 7vw, 48px) clamp(16px, 5vw, 40px)', boxSizing:'border-box' }}>
          <div style={{ width:'100%', maxWidth:320 }}>
            <BlurFade delay={0.15}>
              <div style={{ marginBottom:28 }}>
                <div style={{
                  display:'inline-flex', alignItems:'center', gap:6,
                  background:'color-mix(in oklch, var(--mf-mod-contas) 7%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-mod-contas) 16%, transparent)',
                  borderRadius: 'var(--mf-r-xl)', padding:'4px 12px', marginBottom:20,
                }}>
                  <span style={{ color:'var(--mf-mod, var(--mf-accent-500))', display:'flex' }}><LockIcon /></span>
                  <span style={{ color:'var(--mf-mod, var(--mf-accent-500))', fontSize: 'var(--mf-t-micro)', fontWeight:600 }}>{texto.selo}</span>
                </div>
                <h2 style={{ color:'var(--mf-text)', fontSize:23, fontWeight:800, margin:'0 0 6px', letterSpacing:'-.4px' }}>
                  {texto.titulo}
                </h2>
                <p style={{ color:'var(--mf-text-2)', fontSize: 'var(--mf-t-sm)', margin:0, lineHeight:1.6 }}>
                  {modo === 'redefinir' && !codigo ? 'Este link está incompleto. Peça um novo em "Esqueci minha senha".' : texto.sub}
                </p>
              </div>
            </BlurFade>

            {confirmacao ? (
              <motion.button
                type="button" onClick={() => trocar('entrar')}
                whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.98 }}
                style={{
                  width:'100%', padding:'12px 16px', borderRadius: 'var(--mf-r-md)', border:'none', cursor:'pointer',
                  background: 'linear-gradient(135deg, var(--cyan2), var(--mf-mod, var(--mf-accent-500)))',
                  color:'var(--mf-bg)', fontWeight:700, fontSize: 'var(--mf-t-body)', fontFamily:'var(--font)',
                  boxShadow:'0 0 18px color-mix(in oklch, var(--mf-mod-contas) 28%, transparent)',
                }}
              >
                Voltar para o login
              </motion.button>
            ) : (

            <BlurFade delay={0.25}>
              <form onSubmit={handleSubmit} style={{ display:'flex', flexDirection:'column', gap:14 }}>
                {modo === 'cadastro' && (
                  <Campo rotulo="NOME" icone={<UserIcon />} type="text" value={nome}
                    onChange={e => setNome(e.target.value)} placeholder="Seu nome" autoComplete="name" required />
                )}
                {modo === 'codigo' && (
                  <Campo
                    rotulo="CÓDIGO" icone={<LockIcon />} type="text" value={codigoApp}
                    onChange={e => setCodigoApp(e.target.value)} placeholder="123 456"
                    inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={12}
                    data-codigo-2fa
                  />
                )}
                {modo !== 'redefinir' && modo !== 'codigo' && (
                  <Campo
                    rotulo={modo === 'entrar' ? 'E-MAIL OU USUÁRIO' : 'E-MAIL'}
                    icone={modo === 'entrar' ? <UserIcon /> : <MailIcon />}
                    type={modo === 'entrar' ? 'text' : 'email'} value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="voce@email.com"
                    autoComplete={modo === 'entrar' ? 'username' : 'email'} autoFocus required
                  />
                )}
                {modo !== 'esqueci' && modo !== 'codigo' && (
                  <div>
                    <Campo
                      rotulo={modo === 'redefinir' ? 'SENHA NOVA' : 'SENHA'} icone={<LockIcon />}
                      direita={olho(showPass, () => setShowPass(v => !v))}
                      type={showPass ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                      placeholder={comConfirmacao ? 'Mínimo de 8 caracteres' : '••••••••'}
                      autoComplete={comConfirmacao ? 'new-password' : 'current-password'}
                      minLength={comConfirmacao ? 8 : undefined} autoFocus={modo === 'redefinir'} required
                    />
                    {modo === 'entrar' && recuperacao && (
                      <div style={{ textAlign:'right', marginTop:6 }}>
                        <button type="button" style={{ ...link, fontSize:'var(--mf-t-xs)', fontWeight:500 }} onClick={() => trocar('esqueci')}>
                          Esqueci minha senha
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {comConfirmacao && (
                  <Campo
                    rotulo="CONFIRMAR SENHA" icone={<LockIcon />}
                    direita={olho(showConfirma, () => setShowConfirma(v => !v))}
                    type={showConfirma ? 'text' : 'password'} value={confirma} onChange={e => setConfirma(e.target.value)}
                    placeholder="Repita a senha" autoComplete="new-password" required
                  />
                )}

                <AnimatePresence>
                  {error && (
                    <motion.div
                      initial={{ opacity:0, y:-4 }} animate={{ opacity:1, y:0 }} exit={{ opacity:0, y:-4 }}
                      transition={{ duration:.2 }}
                      style={{
                        background:'color-mix(in oklch, var(--mf-danger-500) 8%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-danger-500) 22%, transparent)',
                        borderRadius: 'var(--mf-r-sm)', padding:'8px 12px', color:'var(--mf-danger-500)', fontSize: 'var(--mf-t-sm)',
                      }}
                    >
                      {error}
                    </motion.div>
                  )}
                </AnimatePresence>

                <motion.button
                  type="submit"
                  disabled={loading || (modo === 'redefinir' && !codigo)}
                  whileHover={loading ? {} : { scale: 1.01, boxShadow: '0 0 28px color-mix(in oklch, var(--mf-mod-contas) 45%, transparent)' }}
                  whileTap={loading ? {} : { scale: 0.98 }}
                  style={{
                    marginTop:4, padding:'12px 16px', borderRadius: 'var(--mf-r-md)', border:'none',
                    cursor: loading ? 'not-allowed' : 'pointer',
                    background: 'linear-gradient(135deg, var(--cyan2), var(--mf-mod, var(--mf-accent-500)))',
                    color:'var(--mf-bg)', fontWeight:700, fontSize: 'var(--mf-t-body)',
                    display:'flex', alignItems:'center', justifyContent:'center', gap:8,
                    opacity: loading ? 0.65 : 1,
                    boxShadow:'0 0 18px color-mix(in oklch, var(--mf-mod-contas) 28%, transparent)',
                    transition:'opacity .18s',
                    fontFamily:'var(--font)',
                  }}
                >
                  {loading ? (
                    <>
                      <svg style={{ animation:'spin .8s linear infinite' }} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M21 12a9 9 0 11-9-9"/></svg>
                      {texto.indo}
                    </>
                  ) : (
                    <>
                      {texto.botao}
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    </>
                  )}
                </motion.button>

                <div style={{ textAlign:'center', color:'var(--mf-text-3)', fontSize: 'var(--mf-t-sm)', marginTop:2 }}>
                  {modo === 'entrar'
                    ? <>Ainda não tem acesso? <button type="button" style={link} onClick={() => trocar('cadastro')}>Criar conta</button></>
                    : modo === 'cadastro'
                      ? <>Já tem acesso? <button type="button" style={link} onClick={() => trocar('entrar')}>Entrar</button></>
                      : <button type="button" style={link} onClick={() => trocar('entrar')}>Voltar para o login</button>}
                </div>
              </form>
            </BlurFade>
            )}

            <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, marginTop:20 }}>
              <div style={{ width:6, height:6, background:'var(--mf-success-500)', borderRadius: 'var(--mf-r-full)', boxShadow:'0 0 6px var(--mf-success-500)' }} />
              <span style={{ color:'var(--mf-text-3)', fontSize: 'var(--mf-t-xs)' }}>Conexão segura via HTTPS</span>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Footer legal */}
      <motion.div
        initial={{ opacity:0 }} animate={{ opacity:1 }} transition={{ delay:.5, duration:.4 }}
        style={{ position:'relative', zIndex:1, marginTop:24, textAlign:'center', lineHeight:1.7 }}
      >
        <div style={{ fontSize: 'var(--mf-t-micro)', color:'var(--mf-text-3)' }}>
          Nexora é um serviço operado por{' '}
          <strong style={{ color:'var(--mf-text-2)' }}>67.761.040 VITOR MARCELO MOURA DA SILVA</strong>
        </div>
        <div style={{ fontSize: 'var(--mf-t-micro)', color:'var(--mf-text-3)' }}>CNPJ: 67.761.040/0001-27</div>
        <div style={{ marginTop:6, fontSize: 'var(--mf-t-micro)' }}>
          <a href="/termos"     style={{ color:'var(--indigo)', textDecoration:'none' }}>Termos de Uso</a>
          <span style={{ color:'var(--mf-text-3)', margin:'0 6px' }}>·</span>
          <a href="/privacidade" style={{ color:'var(--indigo)', textDecoration:'none' }}>Política de Privacidade</a>
          <span style={{ color:'var(--mf-text-3)', margin:'0 6px' }}>·</span>
          <a href="/" style={{ color:'var(--indigo)', textDecoration:'none' }}>Conheça o Nexora</a>
          {' · '}
          <a href="mailto:contato@instaflow.pro" style={{ color:'var(--indigo)', textDecoration:'none' }}>Contato</a>
        </div>
      </motion.div>

      <style>{`.login-brand-panel{display:flex!important}@media(max-width:600px){.login-brand-panel{display:none!important}}@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
