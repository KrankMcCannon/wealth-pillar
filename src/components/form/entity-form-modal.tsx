'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { type DefaultValues, type FieldValues, type UseFormReturn, useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { withDeadline, ActionTimeoutError } from '@/lib/utils/with-deadline';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Trash2 } from 'lucide-react';
import type { ZodType } from 'zod';
import { cn } from '@/lib/utils';
import {
  ModalWrapper,
  ModalBody,
  ModalFooter,
  type ModalWrapperProps,
} from '@/components/ui/modal-wrapper';
import { FieldGroup } from '@/components/ui/field';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { ModalRootError } from './modal-fields/modal-root-error';
import { formModalStyles } from './form-modal-styles';
import type { EntityFormSubmitHandler } from './use-entity-form-submit';

export type EntityFormModalWrapperProps = Omit<
  ModalWrapperProps,
  'isOpen' | 'onOpenChange' | 'title' | 'children' | 'isLoading'
>;

export interface EntityFormModalDeletionProps {
  enabled: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onDelete: () => Promise<EntityFormDeletionOutcome | void>;
  onVerify: () => Promise<EntityFormDeletionOutcome>;
  testId?: string;
}

export type EntityFormDeletionOutcome =
  { status: 'confirmed' } | { status: 'rejected' } | { status: 'uncertain' };

export interface EntityFormModalFooterActions {
  requestClose: () => void;
  openDeleteDialog?: () => void;
}

export interface EntityFormModalProps<
  TInput extends FieldValues,
  TOutput extends FieldValues = TInput,
> {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  schema: ZodType<TOutput, TInput>;
  defaultValues: DefaultValues<TInput>;
  resetValues?: DefaultValues<TInput>;
  onSubmit: EntityFormSubmitHandler<TOutput, TInput>;
  children: (form: UseFormReturn<TInput, unknown, TOutput>) => ReactNode;
  footer?: (
    form: UseFormReturn<TInput, unknown, TOutput>,
    isSubmitting: boolean,
    actions: EntityFormModalFooterActions
  ) => ReactNode;
  deletion?: EntityFormModalDeletionProps;
  disableOutsideClose?: boolean;
  /** A user-initiated exit with a dirty, unsubmitted form needs an explicit discard. */
  protectUnsavedChanges?: boolean;
  repositionInputs?: boolean;
  formClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
  wrapperProps?: EntityFormModalWrapperProps;
  isLoading?: boolean;
  autoRootError?: boolean;
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  step?:
    | {
        title: string;
        backLabel: string;
        onBack: () => void;
        render: (form: UseFormReturn<TInput, unknown, TOutput>) => ReactNode;
      }
    | undefined;
}

export function EntityFormModal<TInput extends FieldValues, TOutput extends FieldValues = TInput>({
  isOpen,
  onClose,
  title,
  description,
  schema,
  defaultValues,
  resetValues,
  onSubmit,
  children,
  footer,
  deletion,
  disableOutsideClose = false,
  protectUnsavedChanges = false,
  repositionInputs = false,
  formClassName = formModalStyles.formColumn,
  bodyClassName = formModalStyles.scrollBody,
  footerClassName = formModalStyles.stickyFooter,
  wrapperProps,
  isLoading = false,
  autoRootError = true,
  loadFailed = false,
  onRetryLoad,
  step,
}: EntityFormModalProps<TInput, TOutput>) {
  const tStatus = useTranslations('FormStatus');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const keepEditingButton = useRef<HTMLButtonElement>(null);
  const discardReturnFocus = useRef<HTMLElement | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteOutcomeUncertain, setDeleteOutcomeUncertain] = useState(false);
  const [canRetryDelete, setCanRetryDelete] = useState(false);

  const form = useForm<TInput, unknown, TOutput>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const { reset } = form;
  const { isDirty, isSubmitting } = form.formState;
  const hasErrors = Object.keys(form.formState.errors).length > 0;
  const recoveryState = onSubmit.recoveryState ?? 'none';
  const dirtyDraft = protectUnsavedChanges && isDirty && recoveryState === 'none';
  const blockedClose = isSubmitting || isDeleting || deleteOutcomeUncertain;
  const rootError = form.formState.errors.root?.message;

  useEffect(() => {
    if (discardOpen && isOpen) {
      keepEditingButton.current?.focus();
      return;
    }
    const previous = discardReturnFocus.current;
    discardReturnFocus.current = null;
    if (isOpen && previous?.isConnected) previous.focus();
  }, [discardOpen, isOpen]);

  function requestClose() {
    if (blockedClose) return;
    if (!dirtyDraft) {
      onClose();
      return;
    }
    if (discardOpen) return;
    const active = document.activeElement;
    discardReturnFocus.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    setDiscardOpen(true);
  }

  function discardDraft() {
    discardReturnFocus.current = null;
    reset(resetValues ?? defaultValues);
    setDiscardOpen(false);
    onClose();
  }

  useEffect(() => {
    if (isOpen && !isLoading && !isDirty && !isSubmitting && !hasErrors) {
      reset(resetValues ?? defaultValues);
    }
  }, [isOpen, isLoading, resetValues, defaultValues, reset, isDirty, isSubmitting, hasErrors]);

  const openDeleteDialog = useCallback(() => {
    if (deletion?.enabled) {
      setDeleteOpen(true);
    }
  }, [deletion?.enabled]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deletion) return;
    setIsDeleting(true);
    try {
      const verifying = deleteOutcomeUncertain && !canRetryDelete;
      const outcome = await withDeadline(verifying ? deletion.onVerify() : deletion.onDelete());
      if (outcome?.status === 'uncertain') {
        setDeleteOutcomeUncertain(true);
        setCanRetryDelete(verifying);
        return;
      }
      if (outcome?.status === 'rejected') {
        setDeleteOpen(false);
        setDeleteOutcomeUncertain(false);
        setCanRetryDelete(false);
        form.setError('root', { message: tStatus('error') });
        return;
      }
      setDeleteOutcomeUncertain(false);
      setCanRetryDelete(false);
      setDeleteOpen(false);
      onClose();
    } catch (error) {
      form.setError('root', {
        message: tStatus(error instanceof ActionTimeoutError ? 'pending' : 'error'),
      });
      setDeleteOpen(true);
      setDeleteOutcomeUncertain(true);
      setCanRetryDelete(false);
    } finally {
      setIsDeleting(false);
    }
  }, [deletion, onClose, form, tStatus, deleteOutcomeUncertain, canRetryDelete]);

  const handleSubmit = form.handleSubmit(async (values) => {
    if (isLoading || loadFailed) return;
    const controller = new AbortController();
    try {
      // Action boundaries time out first; this also protects custom submit handlers.
      await withDeadline(onSubmit(values, form, controller.signal), 25_000);
    } catch (error) {
      form.setError('root', {
        message: tStatus(error instanceof ActionTimeoutError ? 'timeout' : 'error'),
      });
    } finally {
      controller.abort();
    }
  });

  const footerActions: EntityFormModalFooterActions = {
    requestClose,
    ...(deletion?.enabled ? { openDeleteDialog } : {}),
  };
  const formOpen = isOpen && !deleteOpen;

  return (
    <>
      <ModalWrapper
        isOpen={formOpen}
        onOpenChange={(open) => !open && requestClose()}
        title={discardOpen ? tStatus('discardTitle') : (step?.title ?? title)}
        {...(discardOpen
          ? { description: tStatus('discardDescription') }
          : description !== undefined
            ? { description }
            : {})}
        disableOutsideClose={
          disableOutsideClose || blockedClose || Boolean(step) || dirtyDraft || discardOpen
        }
        repositionInputs={!step && repositionInputs}
        fitVisualViewport={Boolean(step) || !repositionInputs}
        isLoading={isLoading}
        {...wrapperProps}
        showCloseButton={!step && (wrapperProps?.showCloseButton ?? true)}
        drawerCloseClassName={cn(wrapperProps?.drawerCloseClassName, discardOpen && 'invisible')}
        onCloseButtonClick={
          dirtyDraft && !blockedClose ? requestClose : wrapperProps?.onCloseButtonClick
        }
        onPointerDownOutside={
          dirtyDraft && !blockedClose && !step && !discardOpen && !disableOutsideClose
            ? (event) => {
                if (event.defaultPrevented) return;
                event.preventDefault();
                requestClose();
              }
            : wrapperProps?.onPointerDownOutside
        }
        onEscapeKeyDown={
          discardOpen
            ? (event) => {
                event.preventDefault();
                setDiscardOpen(false);
              }
            : step
              ? (event) => {
                  event.preventDefault();
                  step.onBack();
                }
              : dirtyDraft && !blockedClose
                ? (event) => {
                    wrapperProps?.onEscapeKeyDown?.(event);
                    if (event.defaultPrevented) return;
                    event.preventDefault();
                    requestClose();
                  }
                : wrapperProps?.onEscapeKeyDown
        }
        leadingAction={
          discardOpen ? undefined : step ? (
            <button
              type="button"
              onClick={step.onBack}
              className={formModalStyles.shell.closeButton}
              aria-label={step.backLabel}
            >
              <ArrowLeft className="size-5" aria-hidden />
            </button>
          ) : deletion?.enabled ? (
            <button
              type="button"
              data-testid={deletion.testId}
              disabled={form.formState.isSubmitting || isDeleting || deleteOutcomeUncertain}
              onClick={openDeleteDialog}
              className={formModalStyles.shell.leadingButton}
              aria-label={deletion.title}
            >
              <Trash2 className="size-5" aria-hidden />
            </button>
          ) : undefined
        }
      >
        <form
          hidden={Boolean(step) || discardOpen}
          inert={Boolean(step) || discardOpen}
          onSubmit={handleSubmit}
          className={cn(
            'flex min-h-0 flex-1 flex-col',
            formClassName,
            (step || discardOpen) && 'hidden'
          )}
        >
          <ModalBody className={bodyClassName}>
            <FieldGroup className={formModalStyles.fieldsColumn}>
              {loadFailed ? (
                <div role="alert">
                  <p>{tStatus('loadError')}</p>
                  <button type="button" onClick={onRetryLoad} className="underline">
                    {tStatus('retry')}
                  </button>
                </div>
              ) : null}
              {autoRootError && rootError ? <ModalRootError message={rootError} /> : null}
              {recoveryState !== 'none' && !(autoRootError && rootError) ? (
                <p role="status" className={formModalStyles.errorBanner}>
                  {tStatus(
                    recoveryState === 'reenter'
                      ? 'restoredPending'
                      : recoveryState === 'identity_missing'
                        ? 'checkStateBeforeRetry'
                        : 'outcomeUnknown'
                  )}
                </p>
              ) : null}
              {deleteOutcomeUncertain || recoveryState === 'verify' || recoveryState === 'retry' ? (
                <fieldset disabled className="min-w-0 border-0 p-0">
                  {children(form)}
                </fieldset>
              ) : !loadFailed ? (
                children(form)
              ) : null}
              {deleteOutcomeUncertain ? (
                <button
                  type="button"
                  className="min-h-11 self-start underline"
                  disabled={isDeleting}
                  onClick={handleDeleteConfirm}
                >
                  {tStatus('verifyOutcome')}
                </button>
              ) : null}
              {!deleteOutcomeUncertain &&
              (recoveryState === 'verify' || recoveryState === 'reenter') &&
              onSubmit.verifyPending ? (
                <button
                  type="button"
                  className="min-h-11 self-start underline"
                  onClick={async () => {
                    try {
                      await withDeadline(onSubmit.verifyPending?.(form) ?? Promise.resolve());
                    } catch {
                      form.setError('root', { message: tStatus('pending') });
                    }
                  }}
                >
                  {tStatus('verifyOutcome')}
                </button>
              ) : null}
              {!deleteOutcomeUncertain && recoveryState === 'retry' && onSubmit.retryPending ? (
                <button
                  type="button"
                  className="min-h-11 self-start underline"
                  onClick={async () => {
                    try {
                      await withDeadline(onSubmit.retryPending?.(form) ?? Promise.resolve());
                    } catch {
                      form.setError('root', { message: tStatus('pending') });
                    }
                  }}
                >
                  {tStatus('retryOperation')}
                </button>
              ) : null}
            </FieldGroup>
          </ModalBody>
          {footer ? (
            <ModalFooter className={footerClassName}>
              {footer(
                form,
                form.formState.isSubmitting ||
                  deleteOutcomeUncertain ||
                  recoveryState === 'verify' ||
                  recoveryState === 'retry',
                footerActions
              )}
            </ModalFooter>
          ) : null}
        </form>
        {step?.render(form)}
        {discardOpen ? (
          <ModalFooter className={footerClassName}>
            <div className={formModalStyles.footer.dualRow}>
              <button
                type="button"
                className={formModalStyles.footer.dualCancel}
                onClick={discardDraft}
              >
                {tStatus('discardConfirm')}
              </button>
              <button
                ref={keepEditingButton}
                type="button"
                className={formModalStyles.footer.dualSubmit}
                onClick={() => setDiscardOpen(false)}
              >
                {tStatus('continueEditing')}
              </button>
            </div>
          </ModalFooter>
        ) : null}
      </ModalWrapper>

      {deletion ? (
        <ConfirmationDialog
          isOpen={deleteOpen}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteOpen(false)}
          title={deletion.title}
          message={deleteOutcomeUncertain ? tStatus('pending') : deletion.message}
          {...(deleteOutcomeUncertain
            ? { confirmText: tStatus(canRetryDelete ? 'retry' : 'verifyOutcome') }
            : deletion.confirmText !== undefined
              ? { confirmText: deletion.confirmText }
              : {})}
          {...(deletion.cancelText !== undefined ? { cancelText: deletion.cancelText } : {})}
          hideCancel={deleteOutcomeUncertain}
          variant="destructive"
          isLoading={isDeleting}
        />
      ) : null}
    </>
  );
}
