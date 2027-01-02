/** Datas do envio do jeito que se fala: "hoje às 18:00", "amanhã às 09:00", "sex, 09/01 às 12:00". */
export function momentoDe(quando, agora = new Date()) {
  if (!quando) return 'agora';
  const d = new Date(quando);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const meiaNoite = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const dias = Math.round((meiaNoite(d) - meiaNoite(agora)) / 86_400_000);
  if (dias === 0) return `hoje às ${hora}`;
  if (dias === 1) return `amanhã às ${hora}`;
  const dia = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
  return `${dia} às ${hora}`;
}

/** Date → valor de um `<input type="datetime-local">`. */
export function paraCampoLocal(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
