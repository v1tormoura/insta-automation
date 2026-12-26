import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import useContainerDePortal from './useContainerDePortal';
import './Select.css';

/**
 * Select — sobre @radix-ui/react-select (já instalado; única outra tela que
 * usa é o período do Dashboard, estilizado com classes Tailwind que leem
 * `--popover`/`--muted` — tokens que a auditoria do design system já havia
 * apagado (o comentário em tokens.css registra isso: "a auditoria encontrou
 * UM consumidor em todo o projeto"). Esse consumidor é esse Select, e ele
 * decorre de cores que não existem mais; aqui o visual usa os tokens `--mf-*`
 * de verdade, do jeito que o resto do sistema já faz.
 *
 * API de array (`options`), não os sub-componentes do Radix expostos direto:
 * a imensa maioria das telas só precisa de uma lista de opções com rótulo —
 * quem precisar de item composto (ícone, descrição) usa `RadixSelect` direto,
 * este componente não tenta cobrir tudo.
 */
export default function Select({
  value, onValueChange, options, placeholder = 'Selecione…', disabled = false,
  'aria-label': ariaLabel, className = '',
}) {
  const container = useContainerDePortal();
  return (
    <RadixSelect.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <RadixSelect.Trigger className={`mf-select-trigger ${className}`.trim()} aria-label={ariaLabel}>
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon className="mf-select-trigger__icone">
          <ChevronDown size={14} />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal container={container}>
        <RadixSelect.Content position="popper" sideOffset={6} className="mf-select-content">
          <RadixSelect.Viewport className="mf-select-viewport">
            {options.map(o => (
              <RadixSelect.Item key={o.value} value={o.value} disabled={o.disabled} className="mf-select-item">
                <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="mf-select-item__check">
                  <Check size={13} />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
