import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import api from '../services/api';
import { enviarMidias } from '../services/enviarMidias';
import Toast from '../components/Toast';
import PageShell from '../components/PageShell';
import { EsqueletoGrade } from '../components/Estados';
import { rodar, useTarefa, consumir } from '../services/tarefas';
import { Button, Dialog, Dropzone, Select, TextField } from '../design/components';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

function fmt(v) {
  const n = Number(v || 0);
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

const modalOverlay = { position:'fixed', inset:0, background:'color-mix(in oklch, var(--mf-bg) 85%, transparent)', backdropFilter:'blur(6px)', display:'grid', placeItems:'center', zIndex:9999 };

export default function MediaLibrary() {
  const [files, setFiles]         = useState([]);
  const [folders, setFolders]     = useState([]);
  const [activeFolder, setActive] = useState(null);
  const [toast, setToast]         = useState(null);
  /* O upload roda fora da tela (services/tarefas): trocar de página não o perde. */
  const tarefaDeUpload = useTarefa('biblioteca');
  const uploading = tarefaDeUpload?.fase === 'rodando';

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [savingFolder, setSavingFolder]   = useState(false);

  const [moveItem, setMoveItem]     = useState(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [preview, setPreview]       = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);

  const fileInputRef = useRef();

  function toast_(type, title, msg) { setToast({ type, title, message: msg }); setTimeout(() => setToast(null), 3500); }

  /* Biblioteca de mídia costuma trazer centenas de arquivos e demora o
     bastante para a espera ser percebida. O esqueleto vale só na primeira
     carga — depois o conteúdo já está na tela. */
  const [primeiraCarga, setPrimeiraCarga] = useState(true);

  async function load() {
    try {
      const res = await api.get('/media');
      const data = res.data;
      const allFiles = data.files || data || [];
      const rawFolders = data.folders || [...new Set(allFiles.map(f => f.folder).filter(Boolean))];
      const allFolders = rawFolders.filter(f => f && f !== 'default');
      setFiles(allFiles);
      const merged = [...new Set(allFolders)].sort();
      setFolders(merged);
      setActive(prev => merged.includes(prev) ? prev : (merged[0] || null));
    } catch { toast_('error', 'Erro', 'Erro ao carregar biblioteca.'); }
    finally { setPrimeiraCarga(false); }
  }

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- roda só quando estes mudam, de propósito

  function upload(rawFiles) {
    if (!rawFiles.length || uploading) return;
    const pasta = activeFolder;
    rodar('biblioteca', { rotulo: `Enviando ${rawFiles.length} arquivo(s) para a Biblioteca`, rota: '/biblioteca', etapa: 'Subindo os arquivos', dados: { local: true } },
      async progresso => {
        const media = await enviarMidias(rawFiles, {
          folder: pasta || 'default',
          aoProgredir: (env, tot) => progresso({ pct: tot ? Math.min(99, Math.round((env / tot) * 100)) : null }),
        });
        return { mensagem: `${media.length} arquivo(s) adicionado(s)${pasta ? ` à pasta "${pasta}"` : ''}.` };
      }).catch(() => {});
  }

  /* O fim do upload — na hora ou ao voltar para a Biblioteca. */
  useEffect(() => {
    if (!tarefaDeUpload || tarefaDeUpload.fase === 'rodando') return;
    if (tarefaDeUpload.fase === 'ok') { load(); toast_('success', 'Upload concluído', tarefaDeUpload.mensagem); }  
    else toast_('error', 'Erro', tarefaDeUpload.mensagem || 'Falha no upload.');
    consumir('biblioteca');
  }, [tarefaDeUpload]); // eslint-disable-line react-hooks/exhaustive-deps

  async function deleteFile(id) {
    const item = files.find(f => f.id === id);
    setConfirmModal({ type: 'file', id, name: item?.originalName || 'esta mídia' });
  }

  async function doDeleteFile(id) {
    try { await api.delete(`/media/${id}`); await load(); toast_('success', 'Removida', 'Mídia excluída.'); }
    catch (e) { toast_('error', 'Não foi possível', e.response?.data?.error || 'Falha ao excluir.'); }
    setConfirmModal(null);
  }

  async function createFolder() {
    const name = newFolderName.trim();
    if (!name) return;
    setSavingFolder(true);
    try {
      await api.post('/media/folder', { name });
      await load();
      setActive(name.toLowerCase().replace(/[^a-z0-9_\-\s]/g, '').trim());
      setNewFolderOpen(false);
      setNewFolderName('');
      toast_('success', 'Pasta criada', `"${name}" adicionada.`);
    } catch (e) { toast_('error', 'Erro', e.response?.data?.error || 'Falha ao criar pasta.'); }
    finally { setSavingFolder(false); }
  }

  async function moveFile() {
    if (!moveItem || !moveTarget) return;
    try {
      await api.patch(`/media/${moveItem.id}/folder`, { folder: moveTarget });
      await load();
      setMoveItem(null);
      toast_('success', 'Movida', `Mídia movida para "${moveTarget}".`);
    } catch { toast_('error', 'Erro', 'Falha ao mover.'); }
  }

  async function deleteFolder(name) { setConfirmModal({ type: 'folder', name }); }

  async function doDeleteFolder(name) {
    try {
      await api.delete(`/media/folder/${name}`);
      await load();
      toast_('success', 'Pasta excluída', 'Pasta excluída com sucesso.');
    } catch { toast_('error', 'Erro', 'Falha ao excluir pasta.'); }
    setConfirmModal(null);
  }

  const shown = files.filter(f => !f.filename?.startsWith('__folder_') && (!activeFolder || (f.folder || 'default') === activeFolder));
  const folderCounts = {};
  files.filter(f => !f.filename?.startsWith('__folder_')).forEach(f => {
    const k = f.folder;
    if (k && k !== 'default') folderCounts[k] = (folderCounts[k] || 0) + 1;
  });

  const pageIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/>
    </svg>
  );

  const pageActions = (
    <div style={{ display:'flex', gap:8 }}>
      <Button variant="ghost" size="sm" onClick={() => setNewFolderOpen(true)}>📁 Nova pasta</Button>
      <Button variant="primary" size="sm" onClick={() => fileInputRef.current?.click()} loading={uploading}>
        <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple style={{ display:'none' }}
          onChange={e => upload(Array.from(e.target.files || []))} />
        {uploading ? `Enviando${tarefaDeUpload?.pct != null ? ` ${tarefaDeUpload.pct}%` : '...'}` : '⬆️ Upload'}
      </Button>
    </div>
  );

  return (
    <>
      <Toast toast={toast} onClose={() => setToast(null)} />
      <PageShell icon={pageIcon} title="Biblioteca de Mídias" subtitle="Organize seus vídeos e imagens em pastas para reutilizar nas postagens." accent="purple" actions={pageActions}>

        <div className="layout-media-lib">

          {/* Sidebar de pastas */}
          <div style={{ background:'color-mix(in oklch, var(--mf-bg) 80%, transparent)', border:'1px solid var(--mf-border)', borderRadius: 'var(--mf-r-lg)', overflow:'hidden', position:'sticky', top:20 }}>
            <div style={{ padding:'12px 12px', borderBottom:'1px solid var(--mf-border)', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <span style={{ fontSize: 'var(--mf-t-nano)', fontWeight:700, color:'var(--mf-text-3)', textTransform:'uppercase', letterSpacing:'.06em', fontFamily:'var(--mf-mono)' }}>Pastas</span>
              <button onClick={() => setNewFolderOpen(true)} style={{ width:22, height:22, borderRadius: 'var(--mf-r-sm)', background:'color-mix(in oklch, var(--mf-primary-500) 15%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-primary-500) 30%, transparent)', color:'var(--mf-primary-600)', cursor:'pointer', fontSize: 'var(--mf-t-body)', display:'flex', alignItems:'center', justifyContent:'center' }}>+</button>
            </div>
            <div style={{ padding:'8px' }}>
              {folders.length === 0 && (
                <div style={{ padding:'12px 8px', fontSize: 'var(--mf-t-xs)', color:'var(--mf-text-3)', textAlign:'center' }}>Clique em "+" para criar uma pasta.</div>
              )}
              {folders.map(f => (
                <div key={f} onClick={() => setActive(f)}
                  style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 8px', borderRadius: 'var(--mf-r-sm)', cursor:'pointer', marginBottom:2, background: activeFolder === f ? 'color-mix(in oklch, var(--mf-primary-500) 15%, transparent)' : 'transparent', border: activeFolder === f ? '1px solid color-mix(in oklch, var(--mf-primary-500) 25%, transparent)' : '1px solid transparent', transition:'all .15s' }}
                  onMouseEnter={e => { if (activeFolder !== f) e.currentTarget.style.background = 'var(--mf-border-subtle)'; }}
                  onMouseLeave={e => { if (activeFolder !== f) e.currentTarget.style.background = 'transparent'; }}
                >
                  <div style={{ display:'flex', alignItems:'center', gap:7, minWidth:0 }}>
                    <span style={{ fontSize: 'var(--mf-t-sm)' }}>📁</span>
                    <span style={{ fontSize: 'var(--mf-t-xs)', fontWeight: activeFolder === f ? 600 : 400, color: activeFolder === f ? 'var(--mf-primary-500)' : 'var(--mf-text-2)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{f}</span>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:4, flexShrink:0 }}>
                    <span style={{ fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)', background:'color-mix(in oklch, var(--mf-bg) 50%, transparent)', borderRadius: 'var(--mf-r-md)', padding:'2px 4px' }}>{folderCounts[f] || 0}</span>
                    <button onClick={e => { e.stopPropagation(); deleteFolder(f); }} style={{ width:17, height:17, borderRadius: 'var(--mf-r-xs)', background:'transparent', border:'none', color:'var(--mf-text-3)', cursor:'pointer', fontSize: 'var(--mf-t-nano)', display:'flex', alignItems:'center', justifyContent:'center' }}>✕</button>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ borderTop:'1px solid var(--mf-border)', padding:'8px 12px', display:'flex', flexDirection:'column', gap:5 }}>
              {[
                { l:'Total',   v:files.filter(f => !f.filename?.startsWith('__folder_')).length, c:'var(--mf-primary-600)' },
                { l:'Vídeos',  v:files.filter(f => f.type === 'video').length,                    c:'var(--mf-primary-500)'  },
                { l:'Imagens', v:files.filter(f => f.type === 'image').length,                    c:'oklch(0.72 0.18 150)' },
              ].map(s => (
                <div key={s.l} style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <span style={{ fontSize: 'var(--mf-t-micro)', color:'var(--mf-text-3)' }}>{s.l}</span>
                  <span style={{ fontSize: 'var(--mf-t-sm)', fontWeight:700, color:s.c }}>{s.v}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Main area */}
          <div>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:12 }}>
              <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                <span style={{ fontSize: 'var(--mf-t-h1)' }}>📁</span>
                <div>
                  <div style={{ fontSize: 'var(--mf-t-body)', fontWeight:700, color:'var(--mf-text)' }}>{activeFolder || 'Todos os arquivos'}</div>
                  <div style={{ fontSize: 'var(--mf-t-micro)', color:'var(--mf-text-3)' }}>{shown.length} arquivo(s)</div>
                </div>
              </div>
            </div>

            {/* Drop zone */}
            <div style={{ marginBottom:14 }}>
              <Dropzone
                accept="image/*,video/*"
                onFiles={upload}
                label={activeFolder ? `Arraste para "${activeFolder}" ou clique` : 'Arraste arquivos ou clique'}
                hint="MP4, MOV, JPG, PNG · Múltiplos arquivos"
                busy={uploading}
                busyLabel={`Enviando${tarefaDeUpload?.pct != null ? `… ${tarefaDeUpload.pct}%` : '...'}`}
              />
            </div>

            {/* Grid */}
            {/* O esqueleto vem ANTES de "tem arquivo?": posto dentro daquele
                ramo, ele exigia `shown.length > 0` e `!shown.length` ao mesmo
                tempo — condição impossível, código morto. */}
            {primeiraCarga && !shown.length ? (
              <EsqueletoGrade itens={12} minimo={124} />
            ) : shown.length > 0 ? (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(148px,1fr))', gap:10 }}>
                {shown.map((item, i) => (
                  <motion.div key={item.id} initial={{ opacity:0, y:6 }} animate={{ opacity:1, y:0 }} transition={{ delay:i*.02 }}
                    style={{ background:'color-mix(in oklch, var(--mf-surface-1) 80%, transparent)', border:'1px solid var(--mf-border)', borderRadius: 'var(--mf-r-md)', overflow:'hidden' }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = 'color-mix(in oklch, var(--mf-primary-500) 40%, transparent)'}
                    onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--mf-border)'}
                  >
                    <div onClick={() => setPreview(item)} style={{ width:'100%', aspectRatio:'1', background:'var(--mf-bg)', cursor:'pointer', position:'relative', overflow:'hidden' }}>
                      {item.type === 'video' ? (
                        <video src={`${API}${item.url}`} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                      ) : item.type === 'image' ? (
                        <img src={`${API}${item.url}`} alt={item.originalName} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                      ) : (
                        <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', fontSize: 'var(--mf-t-display)' }}>📄</div>
                      )}
                      <span style={{ position:'absolute', top:6, left:6, fontSize: 'var(--mf-t-nano)', fontWeight:700, padding:'2px 4px', borderRadius: 'var(--mf-r-xs)', background: item.type === 'video' ? 'color-mix(in oklch, var(--mf-primary-500) 85%, transparent)' : 'oklch(0.72 0.18 150 / 0.85)', color:'var(--mf-text)', letterSpacing:.4 }}>
                        {item.type === 'video' ? 'VID' : 'IMG'}
                      </span>
                    </div>
                    <div style={{ padding:'8px 8px' }}>
                      {/* DUAS linhas, não uma com "…".

                          Medido na tela: os arquivos que vêm do Instagram são
                          "(new)iguana.48857380_1785665793_3954773593527109116_36483433700.mp4".
                          Numa linha só, os 34 caracteres que cabem são iguais em
                          todos — oito itens diferentes viram oito linhas
                          idênticas, e escolher mídia é o que se faz nesta tela.
                          Cortar no meio também não resolve: o fim (o id da
                          conta) também é comum. O que separa um do outro é o
                          miolo, e é ele que a segunda linha revela. */}
                      <div style={{ fontSize: 'var(--mf-t-micro)', fontWeight:600, color:'var(--mf-text)', overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', lineHeight:1.35, wordBreak:'break-all' }} title={item.originalName}>{item.originalName}</div>
                      <div style={{ fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)', marginTop:2 }}>{fmt(item.size)}</div>
                    </div>
                    <div style={{ display:'flex', gap:6, padding:'0 8px 8px' }}>
                      <Button variant="secondary" size="sm" style={{ flex:1, justifyContent:'center' }}
                        onClick={() => { setMoveItem(item); setMoveTarget(folders.find(f => f !== item.folder) || folders[0] || ''); }}>
                        Mover
                      </Button>
                      <Button variant="danger" size="sm" style={{ flex:1, justifyContent:'center' }} onClick={() => deleteFile(item.id)}>
                        Excluir
                      </Button>
                    </div>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign:'center', padding:'48px 16px', color:'var(--mf-text-3)', background:'color-mix(in oklch, var(--mf-bg) 40%, transparent)', borderRadius: 'var(--mf-r-lg)', border:'1px dashed var(--mf-border)' }}>
                <div style={{ fontSize: 'var(--mf-t-display)', marginBottom:10 }}>📂</div>
                <div style={{ fontSize: 'var(--mf-t-body)', fontWeight:600, color:'var(--mf-text-2)' }}>Pasta vazia</div>
                <div style={{ fontSize: 'var(--mf-t-xs)', marginTop:4 }}>Arraste arquivos ou clique em "Upload" para adicionar mídias.</div>
              </div>
            )}
          </div>
        </div>

        {/* Modal nova pasta */}
        <Dialog
          open={newFolderOpen}
          onClose={() => setNewFolderOpen(false)}
          title="📁 Nova pasta"
          width={460}
          footer={<>
            <Button variant="ghost" onClick={() => setNewFolderOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={createFolder} disabled={!newFolderName.trim()} loading={savingFolder}>
              Criar pasta
            </Button>
          </>}
        >
          <TextField data-autofoco placeholder="Ex.: clientes, reels-jan, stories"
            value={newFolderName} onChange={e => setNewFolderName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && createFolder()}
            hint="Use letras minúsculas, números e hífens." />
        </Dialog>

        {/* Modal mover mídia */}
        <Dialog
          open={!!moveItem}
          onClose={() => setMoveItem(null)}
          title="Mover mídia"
          width={460}
          footer={<>
            <Button variant="ghost" onClick={() => setMoveItem(null)}>Cancelar</Button>
            <Button variant="primary" onClick={moveFile}>Mover</Button>
          </>}
        >
          {moveItem && <>
            <p style={{ fontSize: 'var(--mf-t-sm)', color:'var(--mf-text-2)', margin:'0 0 12px' }}>
              Mover <strong style={{ color:'var(--mf-text)' }}>{moveItem.originalName}</strong> para:
            </p>
            <Select value={moveTarget} onValueChange={setMoveTarget} className="mf-select-trigger--cheio"
              options={folders.filter(f => f !== moveItem.folder).map(f => ({ value: f, label: f }))} />
          </>}
        </Dialog>

        {/* Preview */}
        {preview && (
          <div style={{ ...modalOverlay, cursor:'zoom-out' }} onClick={() => setPreview(null)}>
            <div onClick={e => e.stopPropagation()} style={{ maxWidth:'90vw', maxHeight:'90vh', borderRadius: 'var(--mf-r-md)', overflow:'hidden', background:'#000', position:'relative' }}>
              <button onClick={() => setPreview(null)} style={{ position:'absolute', top:10, right:10, background:'oklch(0 0 0 / 0.6)', border:'none', color:'var(--mf-text)', borderRadius: 'var(--mf-r-full)', width:32, height:32, cursor:'pointer', fontSize: 'var(--mf-t-h2)', zIndex:10 }}>×</button>
              {preview.type === 'video' ? (
                <video src={`${API}${preview.url}`} controls autoPlay style={{ maxWidth:'85vw', maxHeight:'85vh', display:'block' }} />
              ) : (
                <img src={`${API}${preview.url}`} alt={preview.originalName} style={{ maxWidth:'85vw', maxHeight:'85vh', display:'block' }} />
              )}
            </div>
          </div>
        )}

        {/* Confirm delete */}
        <Dialog
          open={!!confirmModal}
          onClose={() => setConfirmModal(null)}
          title={confirmModal?.type === 'folder' ? 'Excluir pasta' : 'Excluir mídia'}
          width={420}
          footer={<>
            <Button variant="ghost" onClick={() => setConfirmModal(null)}>Cancelar</Button>
            <Button variant="danger" onClick={() => confirmModal.type === 'folder' ? doDeleteFolder(confirmModal.name) : doDeleteFile(confirmModal.id)}>
              Excluir
            </Button>
          </>}
        >
          {confirmModal && <>
            <div style={{ width:52, height:52, borderRadius: 'var(--mf-r-lg)', background:'color-mix(in oklch, var(--mf-danger-500) 7%, transparent)', border:'1px solid oklch(0.38 0.12 15 / 0.3)', display:'flex', alignItems:'center', justifyContent:'center', marginBottom:18 }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--mf-danger-500)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
                <path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
              </svg>
            </div>
            <p style={{ fontSize: 'var(--mf-t-sm)', color:'var(--mf-text-2)', margin:'0 0 4px', lineHeight:1.55 }}>
              {confirmModal.type === 'folder' ? 'Tem certeza que deseja excluir a pasta:' : 'Tem certeza que deseja excluir:'}
            </p>
            <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight:600, color:'var(--mf-text)', background:'color-mix(in oklch, var(--mf-danger-500) 4%, transparent)', border:'1px solid oklch(0.38 0.12 15 / 0.2)', borderRadius: 'var(--mf-r-sm)', padding:'8px 12px', margin:'6px 0 8px', wordBreak:'break-all' }}>
              {confirmModal.type === 'folder' ? `📁 ${confirmModal.name}` : confirmModal.name}
            </div>
            {confirmModal.type === 'folder'
              ? <p style={{ fontSize: 'var(--mf-t-xs)', color:'var(--mf-text-3)', margin:0 }}>As mídias desta pasta não serão excluídas.</p>
              : <p style={{ fontSize: 'var(--mf-t-xs)', color:'var(--mf-text-3)', margin:0 }}>Esta ação não pode ser desfeita.</p>
            }
          </>}
        </Dialog>

      </PageShell>
    </>
  );
}
