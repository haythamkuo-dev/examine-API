import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type AnimationEvent,
  type MouseEvent,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

const modalExitDurationMs = 240;

type ModalOptions = {
  title: string;
  children: ReactNode;
  description?: string;
  dismissible?: boolean;
};

type ModalProviderProps = PropsWithChildren<{
  disabled?: boolean;
}>;

type ModalContextValue = {
  openModal: (options: ModalOptions) => void;
  closeModal: () => void;
  isOpen: boolean;
};

const ModalContext = createContext<ModalContextValue | null>(null);

const focusableSelector =
  [
    'button:not(:disabled)',
    'input:not(:disabled):not([type="hidden"])',
    'select:not(:disabled)',
    'textarea:not(:disabled)',
    'a[href]',
    '[tabindex]',
    '[contenteditable="true"]',
  ].join(', ');

const getFocusableElements = (root: HTMLElement | null): HTMLElement[] => {
  if (!root) {
    return [];
  }

  return Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)).filter((element) => {
    if (element.matches(':disabled') || element.tabIndex < 0) {
      return false;
    }

    let ancestor: HTMLElement | null = element;
    while (ancestor) {
      if (
        ancestor.hasAttribute('hidden') ||
        ancestor.hasAttribute('inert') ||
        ancestor.getAttribute('aria-hidden') === 'true'
      ) {
        return false;
      }

      const style = window.getComputedStyle(ancestor);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }

      if (ancestor === root) {
        break;
      }
      ancestor = ancestor.parentElement;
    }

    return true;
  });
};

/**
 * Provides modal state and a portal rendering surface for the current UI scope.
 *
 * @param props Standard React children and an optional disabled state that closes the active modal.
 * @returns Context provider that enables modal opening and closing within its scope.
 * @throws {Error} If a descendant calls `useModal` outside a modal provider.
 */
export function ModalProvider({ children, disabled = false }: ModalProviderProps) {
  const [modalOptions, setModalOptions] = useState<ModalOptions | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [portalRoot, setPortalRoot] = useState<HTMLDivElement | null>(null);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  const lastActiveElementRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && modalOptions && !isClosing) {
      setIsClosing(true);
    }
  }

  useLayoutEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }

    if (!modalOptions) {
      document.body.style.removeProperty('overflow');
      document.body.style.removeProperty('padding-right');

      const previousElement = lastActiveElementRef.current;
      lastActiveElementRef.current = null;
      if (previousElement?.isConnected) {
        previousElement.focus();
      }
      return;
    }

    if (!lastActiveElementRef.current) {
      lastActiveElementRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
  }, [modalOptions]);

  useLayoutEffect(() => {
    if (!modalOptions) {
      return;
    }

    const focusableElements = getFocusableElements(panelRef.current);
    const autofocusElement = panelRef.current?.querySelector<HTMLElement>('[data-modal-autofocus="true"]');
    const element =
      (autofocusElement && focusableElements.includes(autofocusElement) ? autofocusElement : null) ??
      focusableElements[0] ??
      panelRef.current;
    element?.focus?.();
  }, [modalOptions]);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const finishClose = useCallback(() => {
    clearCloseTimer();
    setModalOptions(null);
    setIsClosing(false);
  }, [clearCloseTimer]);

  const closeModal = useCallback(() => {
    setIsClosing(true);
    clearCloseTimer();
    closeTimerRef.current = setTimeout(finishClose, modalExitDurationMs);
  }, [clearCloseTimer, finishClose]);

  const openModal = useCallback((options: ModalOptions) => {
    if (disabled) {
      return;
    }

    clearCloseTimer();
    setIsClosing(false);
    setModalOptions(options);
  }, [clearCloseTimer, disabled]);

  useEffect(() => {
    if (!isClosing || closeTimerRef.current !== null) {
      return;
    }

    closeTimerRef.current = setTimeout(finishClose, modalExitDurationMs);
    return clearCloseTimer;
  }, [clearCloseTimer, finishClose, isClosing]);

  useEffect(
    () => () => {
      clearCloseTimer();

      if (typeof document === 'undefined') {
        return;
      }

      document.body.style.removeProperty('overflow');
      document.body.style.removeProperty('padding-right');

      const previousElement = lastActiveElementRef.current;
      lastActiveElementRef.current = null;
      if (previousElement?.isConnected) {
        previousElement.focus();
      }
    },
    [clearCloseTimer],
  );

  const handleExitAnimationEnd = useCallback(
    (event: AnimationEvent<HTMLDivElement>) => {
      if (!isClosing || event.target !== event.currentTarget || event.animationName !== 'modal-backdrop-exit') {
        return;
      }

      finishClose();
    },
    [finishClose, isClosing],
  );

  const handleOverlayClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!modalOptions?.dismissible) {
        return;
      }

      if (event.target === event.currentTarget) {
        closeModal();
      }
    },
    [closeModal, modalOptions?.dismissible],
  );

  useLayoutEffect(() => {
    if (!modalOptions) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const panel = panelRef.current;
        if (!panel) {
          return;
        }

        const focusableElements = getFocusableElements(panel);
        if (focusableElements.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        const activeElement = document.activeElement;
        const activeIndex = focusableElements.indexOf(activeElement as HTMLElement);

        if (!panel.contains(activeElement) || activeIndex === -1) {
          event.preventDefault();
          (event.shiftKey ? lastElement : firstElement).focus();
          return;
        }

        if (event.shiftKey && activeIndex === 0) {
          event.preventDefault();
          lastElement.focus();
        } else if (!event.shiftKey && activeIndex === focusableElements.length - 1) {
          event.preventDefault();
          firstElement.focus();
        }
        return;
      }

      if (modalOptions.dismissible && event.key === 'Escape') {
        event.preventDefault();
        closeModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeModal, modalOptions]);

  const value = useMemo(
    () => ({
      openModal,
      closeModal,
      isOpen: modalOptions !== null,
    }),
    [closeModal, modalOptions, openModal],
  );

  return (
    <ModalContext.Provider value={value}>
      {children}
      <div ref={setPortalRoot} data-global-modal-root="true" />
      {modalOptions && portalRoot
        ? createPortal(
            <div
              className={`${
                isClosing ? 'modal-backdrop-exit pointer-events-none' : 'modal-backdrop-enter'
              } fixed inset-0 z-[1000] flex items-center justify-center bg-[var(--modal-backdrop-bg)] px-4 py-6 backdrop-blur-sm`}
              onMouseDown={handleOverlayClick}
              onAnimationEnd={handleExitAnimationEnd}
            >
              <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={modalOptions.description ? descriptionId : undefined}
                tabIndex={-1}
                className={`${
                  isClosing ? 'modal-panel-exit' : 'modal-panel-enter'
                } w-full max-w-[min(92vw,640px)] rounded-[28px] border border-[var(--operator-card-border)] bg-[var(--operator-panel-bg)] p-6 text-[var(--color-text)] shadow-[var(--modal-shadow)] outline-none sm:p-8`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 id={titleId} className="text-2xl font-semibold tracking-[-0.03em]">
                      {modalOptions.title}
                    </h2>
                    {modalOptions.description ? (
                      <p id={descriptionId} className="mt-2 text-sm leading-6 text-[color:var(--color-text-muted)]">
                        {modalOptions.description}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label="Close modal"
                    onClick={closeModal}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--operator-card-border)] bg-[var(--operator-ghost-button-bg)] text-[var(--color-text)] transition hover:bg-[var(--operator-ghost-button-hover-bg)]"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
                <div className="mt-6">{modalOptions.children}</div>
              </div>
            </div>,
            portalRoot,
          )
        : null}
    </ModalContext.Provider>
  );
}

/**
 * Reads the modal controller exposed by the nearest {@link ModalProvider}.
 *
 * @returns Modal control methods plus the current open state.
 * @throws {Error} When used outside `ModalProvider`.
 */
export function useModal() {
  const modal = useContext(ModalContext);

  if (!modal) {
    throw new Error('useModal must be used within ModalProvider.');
  }

  return modal;
}
