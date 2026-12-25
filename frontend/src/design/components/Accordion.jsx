import * as RadixAccordion from '@radix-ui/react-accordion';
import { ChevronDown } from 'lucide-react';
import './Accordion.css';

/**
 * Accordion — seções que abrem e fecham (perguntas frequentes, opções
 * avançadas de uma configuração), sobre @radix-ui/react-accordion.
 *
 * `type="single"` (padrão) deixa só uma seção aberta por vez — o jeito
 * certo quando as seções competem por espaço de leitura (FAQ). `"multiple"`
 * deixa abrir várias juntas — o jeito certo pra um formulário com blocos
 * opcionais, onde fechar um não deveria fechar outro que a pessoa também
 * estava preenchendo.
 */
export default function Accordion({ items, type = 'single', collapsible = true, defaultValue, 'aria-label': ariaLabel }) {
  return (
    <RadixAccordion.Root
      className="mf-accordion"
      type={type}
      collapsible={type === 'single' ? collapsible : undefined}
      defaultValue={defaultValue ?? (type === 'multiple' ? [] : undefined)}
      aria-label={ariaLabel}
    >
      {items.map(it => (
        <RadixAccordion.Item key={it.value} value={it.value} disabled={it.disabled} className="mf-accordion__item">
          <RadixAccordion.Header className="mf-accordion__cabecalho">
            <RadixAccordion.Trigger className="mf-accordion__gatilho">
              {it.title}
              <ChevronDown size={14} className="mf-accordion__seta" aria-hidden="true" />
            </RadixAccordion.Trigger>
          </RadixAccordion.Header>
          <RadixAccordion.Content className="mf-accordion__conteudo">
            <div className="mf-accordion__corpo">{it.content}</div>
          </RadixAccordion.Content>
        </RadixAccordion.Item>
      ))}
    </RadixAccordion.Root>
  );
}
