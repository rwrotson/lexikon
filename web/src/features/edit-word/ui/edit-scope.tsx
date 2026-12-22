import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { createRequiredContext } from '@/shared/lib/react';

/** Lets a page keep typed text from being lost when it is about to leave the word. */
export interface EditGuard {
  /** Whether the open field has text that is not saved. */
  isDirty(): boolean;
  /** Saves the open field; resolves to `false` when it has to stay open. */
  flush(): Promise<boolean>;
}

/** What the open field offers to the scope. */
export interface OpenField {
  readonly isDirty: () => boolean;
  readonly commit: () => Promise<boolean>;
  readonly focus: () => void;
}

interface EditScope {
  readonly wordId: string;
  readonly openName: string | null;
  /** Opens a field after saving the open one; does nothing when that one cannot be saved. */
  readonly open: (name: string) => Promise<void>;
  /** Closes a field; `refocus` returns the focus to its trigger. */
  readonly close: (name: string, refocus: boolean) => void;
  readonly register: (field: OpenField) => () => void;
  /** Ref callback of a field's trigger. */
  readonly focusTrigger: (name: string, trigger: HTMLElement | null) => void;
}

const { Provider, useValue } = createRequiredContext<EditScope>('EditScope');

/** The editing state of the word around the caller. */
export const useEditScope = useValue;

/** Keeps at most one field of a word open for editing. */
export function EditScopeProvider({
  wordId,
  guardRef,
  children,
}: {
  readonly wordId: string;
  readonly guardRef?: RefObject<EditGuard | null> | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const [openName, setOpenName] = useState<string | null>(null);
  const field = useRef<OpenField | null>(null);
  const refocusName = useRef<string | null>(null);

  useEffect(() => {
    if (!guardRef) {
      return;
    }
    guardRef.current = {
      isDirty: () => field.current?.isDirty() ?? false,
      flush: async () => {
        const open = field.current;
        const saved = (await open?.commit()) ?? true;
        if (!saved) {
          open?.focus();
        }
        return saved;
      },
    };
    return () => {
      guardRef.current = null;
    };
  }, [guardRef]);

  const register = useCallback((next: OpenField) => {
    field.current = next;
    return () => {
      if (field.current === next) {
        field.current = null;
      }
    };
  }, []);

  const open = useCallback(async (name: string) => {
    const current = field.current;
    if (current && !(await current.commit())) {
      current.focus();
      return;
    }
    setOpenName(name);
  }, []);

  const close = useCallback((name: string, refocus: boolean) => {
    refocusName.current = refocus ? name : null;
    setOpenName((current) => (current === name ? null : current));
  }, []);

  const focusTrigger = useCallback((name: string, trigger: HTMLElement | null) => {
    if (trigger && refocusName.current === name) {
      refocusName.current = null;
      trigger.focus({ preventScroll: true });
    }
  }, []);

  const scope = useMemo(
    () => ({ wordId, openName, open, close, register, focusTrigger }),
    [wordId, openName, open, close, register, focusTrigger],
  );
  return <Provider value={scope}>{children}</Provider>;
}
