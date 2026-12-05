'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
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

  const footerActions: EntityFormModalFooterActions = deletion?.enabled ? { openDeleteDialog } : {};
  const formOpen = isOpen && !deleteOpen;

  return (
    <>
      <ModalWrapper
        isOpen={formOpen}
        onOpenChange={onClose}
        title={step?.title ?? title}
        {...(description !== undefined ? { description } : {})}
        disableOutsideClose={
          disableOutsideClose ||
          isDeleting ||
          deleteOutcomeUncertain ||
          form.formState.isSubmitting ||
          Boolean(step)
        }
        repositionInputs={!step && repositionInputs}
        fitVisualViewport={Boolean(step)}
        isLoading={isLoading}
        {...wrapperProps}
        showCloseButton={step ? false : (wrapperProps?.showCloseButton ?? true)}
        onEscapeKeyDown={
          step
            ? (event) => {
                event.preventDefault();
                step.onBack();
              }
            : wrapperProps?.onEscapeKeyDown
        }
        leadingAction={
          step ? (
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
          hidden={Boolean(step)}
          onSubmit={handleSubmit}
          className={cn('flex min-h-0 flex-1 flex-col', formClassName)}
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
              {autoRootError && form.formState.errors.root?.message ? (
                <ModalRootError message={form.formState.errors.root.message} />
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
