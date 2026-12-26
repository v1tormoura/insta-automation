/**
 * Componentes compartilhados do design system — a primeira leva.
 *
 * Cada um envolve uma classe CSS que já existia em `design/` (`.mf-btn*`,
 * `.inp`) ou consolida um padrão copiado à mão em mais de uma tela
 * (`.mf-switch`, novo aqui). Nenhum reescreve a aparência: a ideia é parar
 * de duplicar o que já funciona, não desenhar de novo.
 *
 * Em uso:
 *   import { Button, Switch, TextField, Card, Badge, Dialog, Select, Tabs,
 *     Tooltip, DropdownMenu, Avatar, Progress, Checkbox, Pagination, Accordion,
 *     Drawer, Dropzone } from '../design/components';
 */
export { default as Button } from './Button';
export { default as Switch } from './Switch';
export { default as TextField } from './TextField';
export { default as Card } from './Card';
export { default as Badge } from './Badge';
export { default as Dialog } from './Dialog';
export { default as Select } from './Select';
export { default as Tabs } from './Tabs';
export { default as Tooltip } from './Tooltip';
export { default as DropdownMenu } from './DropdownMenu';
export { default as Avatar } from './Avatar';
export { default as Progress } from './Progress';
export { default as Checkbox } from './Checkbox';
export { default as Pagination } from './Pagination';
export { default as Accordion } from './Accordion';
export { default as Drawer } from './Drawer';
export { default as Dropzone } from './Dropzone';
