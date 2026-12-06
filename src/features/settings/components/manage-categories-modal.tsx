'use client';

import { useTranslations } from 'next-intl';
import { ModalWrapper } from '@/components/ui/modal-wrapper';
import { CategoryDirectory } from './category-directory';

export interface ManageCategoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Legacy settings deep link. Ordinary navigation opens the catalog page. */
export function ManageCategoriesModal({ isOpen, onClose }: Readonly<ManageCategoriesModalProps>) {
  const t = useTranslations('SettingsSections.Categories');
  return (
    <ModalWrapper isOpen={isOpen} onOpenChange={onClose} title={t('modalTitle')}>
      <CategoryDirectory active={isOpen} surface="drawer" />
    </ModalWrapper>
  );
}
