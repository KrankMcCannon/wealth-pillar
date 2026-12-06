'use client';

import { withDeadline } from '@/lib/utils/with-deadline';

import { useMemo, useState } from 'react';
import { z } from 'zod';
import { useTranslations } from 'next-intl';
import { EntityFormModal } from '@/components/form';
import { ModalTextField } from '@/components/form/modal-fields';
import { ModalFooterActions } from '@/components/ui/modal-footer-actions';
import { toast } from '@/hooks/use-toast';
import { updateUserProfileAction } from '@/features/settings';
import { useSettingsModalsContextOptional } from '@/features/settings/context/settings-modals-context';
import { stitchSettings as s } from '@/styles/home-design-foundation';
import {
  ProfileEmailPromotionError,
  useVerifiedProfileEmail,
} from '../hooks/use-verified-profile-email';

const createEditProfileSchema = (t: ReturnType<typeof useTranslations>) =>
  z.object({
    verificationCode: z.string(),
    name: z.string().trim().min(1, t('validation.nameRequired')).max(100, t('validation.nameMax')),
    email: z
      .string()
      .trim()
      .min(1, t('validation.emailRequired'))
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, t('validation.emailInvalid'))
      .toLowerCase(),
  });

type EditProfileFormData = z.infer<ReturnType<typeof createEditProfileSchema>>;

export interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  currentName: string;
  currentEmail: string;
}

export function EditProfileModal({
  isOpen,
  onClose,
  userId,
  currentName,
  currentEmail,
}: Readonly<EditProfileModalProps>) {
  const t = useTranslations('SettingsModals.EditProfile');
  const editProfileSchema = useMemo(() => createEditProfileSchema(t), [t]);
  const settingsContext = useSettingsModalsContextOptional();
  const { primaryEmail, pendingEmail, verifyEmail, resetVerification, resendVerification } =
    useVerifiedProfileEmail();
  const [verifiedForSync, setVerifiedForSync] = useState<string | null>(null);
  const providerEmailToSync =
    !pendingEmail && primaryEmail && primaryEmail !== currentEmail.trim().toLowerCase()
      ? primaryEmail
      : null;
  const close = () => {
    setVerifiedForSync(null);
    resetVerification();
    onClose();
  };

  const defaultValues = useMemo(
    (): EditProfileFormData => ({
      name: currentName,
      email: currentEmail,
      verificationCode: '',
    }),
    [currentName, currentEmail]
  );

  return (
    <EntityFormModal<EditProfileFormData>
      isOpen={isOpen}
      onClose={close}
      title={t('title')}
      schema={editProfileSchema}
      defaultValues={defaultValues}
      resetValues={defaultValues}
      repositionInputs={false}
      protectUnsavedChanges={!verifiedForSync}
      disableOutsideClose={Boolean(verifiedForSync)}
      bodyClassName={s.modalFormBody}
      footer={(form, _isSubmitting, { requestClose }) => (
        <ModalFooterActions
          variant="dual"
          cancelLabel={t(verifiedForSync ? 'closeSyncButton' : 'cancelButton')}
          submitLabel={t(
            verifiedForSync
              ? 'retrySyncButton'
              : pendingEmail
                ? 'verifyAndSaveButton'
                : 'saveChangesButton'
          )}
          onCancel={requestClose}
          submitType="submit"
          isSubmitting={form.formState.isSubmitting}
        />
      )}
      onSubmit={async (data, form, signal) => {
        if (data.name === currentName && data.email === currentEmail) {
          toast({
            title: t('toast.noChangesTitle'),
            description: t('toast.noChangesDescription'),
            variant: 'info',
          });
          close();
          return;
        }

        if (data.email !== currentEmail && data.email !== verifiedForSync) {
          if (pendingEmail === data.email && !data.verificationCode.trim()) {
            form.setError('verificationCode', { message: t('verificationCodeRequired') });
            return;
          }
          try {
            if (!(await verifyEmail(data.email, data.verificationCode))) {
              form.setValue('verificationCode', '');
              return;
            }
            setVerifiedForSync(data.email);
          } catch (error) {
            if (error instanceof ProfileEmailPromotionError) {
              form.setError('root', { message: t('primaryEmailNotConfirmed') });
            } else {
              form.setError(pendingEmail === data.email ? 'verificationCode' : 'email', {
                message: t('verificationFailed'),
              });
            }
            return;
          }
        }
        if (signal?.aborted) return;

        let updatedUser;
        try {
          const result = await withDeadline(
            updateUserProfileAction(userId, {
              name: data.name === currentName ? undefined : data.name,
              email: data.email === currentEmail ? undefined : data.email,
            })
          );
          if (!result.error) updatedUser = result.data;
        } catch {
          // A refresh/sync deadline cannot undo Clerk's verified primary email.
          // Reissue only the idempotent profile synchronization, not the OTP.
        }
        if (signal?.aborted) return;
        if (!updatedUser) {
          form.setError('root', {
            message: t(
              data.email !== currentEmail ? 'profileSyncFailed' : 'toast.updateFailedDescription'
            ),
          });
          return;
        }

        settingsContext?.onProfileUpdate({
          name: updatedUser.name,
          email: updatedUser.email,
        });
        toast({
          title: t('toast.updatedTitle'),
          description: t('toast.updatedDescription'),
          variant: 'success',
        });
        close();
      }}
    >
      {(form) => (
        <div className={s.formCard}>
          <ModalTextField
            control={form.control}
            name="name"
            label={t('nameLabel')}
            placeholder={t('namePlaceholder')}
            autoComplete="name"
            disabled={form.formState.isSubmitting}
          />
          <ModalTextField
            control={form.control}
            name="email"
            label={t('emailLabel')}
            type="email"
            placeholder={t('emailPlaceholder')}
            autoComplete="email"
            disabled={form.formState.isSubmitting || Boolean(verifiedForSync)}
          />
          {verifiedForSync ? (
            <p role="status" className="px-4 text-sm text-muted-foreground">
              {t('verifiedWaitingSync', { email: verifiedForSync })}
            </p>
          ) : null}
          {providerEmailToSync && !verifiedForSync ? (
            <div className="space-y-1 px-4">
              <p className="text-sm text-muted-foreground">
                {t('verifiedWaitingSync', { email: providerEmailToSync })}
              </p>
              <button
                type="button"
                className="min-h-11 text-sm underline"
                disabled={form.formState.isSubmitting}
                onClick={() => {
                  form.setValue('email', providerEmailToSync, { shouldDirty: true });
                  form.setValue('verificationCode', '');
                  setVerifiedForSync(providerEmailToSync);
                }}
              >
                {t('resumeSyncButton')}
              </button>
            </div>
          ) : null}
          {pendingEmail && !verifiedForSync ? (
            <>
              <p role="status" className="px-4 text-sm text-muted-foreground">
                {t('verificationSent', { email: pendingEmail })}
              </p>
              <ModalTextField
                control={form.control}
                name="verificationCode"
                label={t('verificationCodeLabel')}
                autoComplete="one-time-code"
                type="tel"
                disabled={form.formState.isSubmitting}
              />
              <button
                type="button"
                className="min-h-11 px-4 text-sm underline"
                disabled={form.formState.isSubmitting}
                onClick={async () => {
                  try {
                    await resendVerification();
                  } catch {
                    form.setError('verificationCode', { message: t('verificationFailed') });
                  }
                }}
              >
                {t('resendCodeButton')}
              </button>
            </>
          ) : null}
        </div>
      )}
    </EntityFormModal>
  );
}
