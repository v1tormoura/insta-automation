import * as RadixTabs from '@radix-ui/react-tabs';
import './Tabs.css';

/**
 * Tabs — abas de verdade (troca de PAINEL de conteúdo), sobre
 * @radix-ui/react-tabs. Diferente de `Segmentado` (components/Segmentado.jsx):
 * aquele é um seletor de valor — role="group" com botões `aria-pressed`,
 * correto para "escolher um modo" sem nenhum conteúdo trocando de lugar.
 * Abas de verdade navegam por seta (role="tablist"/"tab"/"tabpanel", que é
 * outro padrão de teclado) porque trocam o que está embaixo — usar o padrão
 * errado para o caso errado é a diferença entre os dois existirem.
 *
 * A pista deslizante é a mesma linguagem visual do Segmentado, de propósito:
 * o produto só tem um jeito de desenhar "escolha entre poucas opções",
 * mesmo quando o papel ARIA por trás é diferente.
 */
export default function Tabs({ value, onValueChange, tabs, children, 'aria-label': ariaLabel }) {
  const idx = Math.max(0, tabs.findIndex(t => t.value === value));
  return (
    <RadixTabs.Root value={value} onValueChange={onValueChange}>
      <RadixTabs.List className="mf-tabs-list" aria-label={ariaLabel} style={{ '--mf-tabs-n': tabs.length, '--mf-tabs-idx': idx }}>
        <span aria-hidden="true" className="mf-tabs-list__indicador" />
        {tabs.map(t => (
          <RadixTabs.Trigger key={t.value} value={t.value} disabled={t.disabled} className="mf-tabs-trigger">
            {t.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {children}
    </RadixTabs.Root>
  );
}

Tabs.Content = function TabsContent({ value, children, className = '' }) {
  return <RadixTabs.Content value={value} className={`mf-tabs-content ${className}`.trim()}>{children}</RadixTabs.Content>;
};
