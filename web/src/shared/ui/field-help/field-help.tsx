import { Field } from '@base-ui/react/field';
import { Popover } from '@base-ui/react/popover';
import type { ReactNode } from 'react';

import styles from './field-help.module.css';

interface FieldHelpProps {
  readonly label: string;
  readonly description: string;
  readonly labelClassName: string | undefined;
}

/** Places a help popover beside a field label and describes its control to assistive technology. */
export function FieldHelp({ label, description, labelClassName }: FieldHelpProps): ReactNode {
  const title = `Help for ${label}`;

  return (
    <div className={styles.heading}>
      <Field.Label className={labelClassName}>{label}</Field.Label>
      <Field.Description hidden>{description}</Field.Description>
      <Popover.Root>
        <Popover.Trigger type="button" className={styles.trigger} aria-label={title} openOnHover>
          <span aria-hidden="true">ⓘ</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="top" className={styles.positioner}>
            <Popover.Popup aria-label={title} className={styles.popup}>
              <Popover.Description>{description}</Popover.Description>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
