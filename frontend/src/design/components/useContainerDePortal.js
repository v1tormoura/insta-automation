/**
 * Container compartilhado para os portais do Radix (Select, Tooltip,
 * DropdownMenu) — com `data-mf`/`data-tema`/`data-densidade` sempre
 * aplicados, do mesmo jeito que `PortalModal` faz pro Dialog e pro Drawer.
 *
 * ── O bug que isso evita
 *
 * Sem um `container` próprio, o `.Portal` do Radix monta direto como filho
 * de <body> — e o `[data-mf]` do produto fica na `<div data-mf>` de dentro
 * de `.mf-app` (ver MainLayout), não em <body>. O conteúdo flutuante nasce
 * FORA desse escopo: nenhuma regra `[data-mf] .mf-select-content` (ou
 * `.mf-tooltip`, `.mf-menu`) alcança, e o que deveria ser um balão ou menu
 * estilizado aparece como texto solto, sem fundo, borda ou sombra nenhuma —
 * só visível em uso real (`data-mf` numa div interna), nunca num teste
 * isolado com o atributo direto no <body>.
 *
 * Um container só, reaproveitado por todo o app — não um por componente —
 * porque é só um alvo de portal, nunca visível por si (o próprio Radix
 * decide o que entra e sai dele).
 */
let compartilhado;

function obterContainer() {
  if (compartilhado) return compartilhado;
  compartilhado = document.createElement('div');
  compartilhado.setAttribute('data-mf', '');
  document.body.appendChild(compartilhado);
  return compartilhado;
}

export default function useContainerDePortal() {
  if (typeof document === 'undefined') return undefined;
  const container = obterContainer();
  /* Mesma leitura de PortalModal — direto no corpo da função, não num
     efeito: só copia dois atributos de onde já valem, sem gerar estado
     novo nem exigir re-render. */
  const casca = document.querySelector('.mf-app') || document.documentElement;
  const tema = casca?.getAttribute?.('data-tema');
  const densidade = casca?.getAttribute?.('data-densidade');
  tema ? container.setAttribute('data-tema', tema) : container.removeAttribute('data-tema');
  densidade ? container.setAttribute('data-densidade', densidade) : container.removeAttribute('data-densidade');
  return container;
}
