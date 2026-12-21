import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ReactElement, ReactNode } from 'react';

import styles from './menu.module.css';

/** Button that opens a list of actions; `label` names the button. */
export function Menu({
  label,
  trigger,
  children,
}: {
  readonly label: string;
  readonly trigger: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger className={styles.trigger} aria-label={label}>
        {trigger}
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner className={styles.positioner} align="end" sideOffset={8}>
          <BaseMenu.Popup className={styles.popup}>{children}</BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

/** Menu items under a heading. */
export function MenuGroup({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel className={styles.heading}>{label}</BaseMenu.GroupLabel>
      {children}
    </BaseMenu.Group>
  );
}

/** Menu action. */
export function MenuItem({
  onClick,
  disabled = false,
  children,
}: {
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <BaseMenu.Item className={styles.item} onClick={onClick} disabled={disabled}>
      {children}
    </BaseMenu.Item>
  );
}

/** Menu item that navigates; `link` is the anchor or router link to render. */
export function MenuLinkItem({
  link,
  children,
}: {
  readonly link: ReactElement;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <BaseMenu.LinkItem className={styles.item} render={link} closeOnClick>
      {children}
    </BaseMenu.LinkItem>
  );
}

/** Headed set of choices of which one is checked; the menu stays open after choosing. */
export function MenuRadioGroup<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly value: Value;
  readonly options: readonly { readonly value: Value; readonly label: string }[];
  readonly onChange: (value: Value) => void;
}): ReactNode {
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel className={styles.heading}>{label}</BaseMenu.GroupLabel>
      <BaseMenu.RadioGroup
        value={value}
        onValueChange={(next) => {
          onChange(next as Value);
        }}
      >
        {options.map((option) => (
          <BaseMenu.RadioItem key={option.value} value={option.value} className={styles.item}>
            {option.label}
            <BaseMenu.RadioItemIndicator className={styles.check}>✓</BaseMenu.RadioItemIndicator>
          </BaseMenu.RadioItem>
        ))}
      </BaseMenu.RadioGroup>
    </BaseMenu.Group>
  );
}

/** Divides groups of menu items. */
export function MenuSeparator(): ReactNode {
  return <BaseMenu.Separator className={styles.separator} />;
}
