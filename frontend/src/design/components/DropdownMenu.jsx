import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import useContainerDePortal from './useContainerDePortal';
import './DropdownMenu.css';

/**
 * DropdownMenu — menu de ações (editar, duplicar, apagar…) atrás de um
 * gatilho, sobre @radix-ui/react-dropdown-menu. Diferente de `Select`: ali
 * a pessoa escolhe um VALOR que o campo passa a mostrar; aqui cada item
 * DISPARA uma ação e o menu fecha — não há "selecionado" para lembrar.
 *
 * `items`: array de `{ label, onSelect, icon?, danger?, disabled? }` ou
 * `{ separator: true }` para uma linha divisória. Fechar pelo teclado
 * (Esc, ou selecionar um item) já vem do Radix; o foco volta pro gatilho
 * sozinho, sem código extra aqui.
 */
export default function DropdownMenu({ trigger, items, align = 'end', 'aria-label': ariaLabel }) {
  const container = useContainerDePortal();
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild aria-label={ariaLabel}>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal container={container}>
        <RadixMenu.Content className="mf-menu" align={align} sideOffset={6}>
          {items.map((it, i) => it.separator
            ? <RadixMenu.Separator key={`sep-${i}`} className="mf-menu__sep" />
            : (
              <RadixMenu.Item key={it.label} disabled={it.disabled}
                className={`mf-menu__item ${it.danger ? 'mf-menu__item--perigo' : ''}`.trim()}
                onSelect={it.onSelect}>
                {it.icon && <span className="mf-menu__icone" aria-hidden="true">{it.icon}</span>}
                {it.label}
              </RadixMenu.Item>
            ))}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
}
