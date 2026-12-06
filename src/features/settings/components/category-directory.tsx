'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { stitchSettings as s } from '@/styles/home-design-foundation';
import { SettingsRow } from './sections/settings-row';
import { CategoryBadge } from '@/components/ui/category-badge';
import { Badge } from '@/components/ui/badge';
import { ModalBody, ModalSection } from '@/components/ui/modal-wrapper';
import { useRequiredCurrentUser } from '@/hooks';
import { useCategories, useReferenceDataStore } from '@/stores/reference-data-store';
import { useModalState } from '@/lib/navigation/url-state';
import { getCategoryManagementAction } from '@/features/categories/actions/category-actions';
import { ModalSearchInput } from '@/components/form/modal-fields/modal-search-input';
import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { isSystemCategory } from '@/features/categories/utils/category-helpers';

export function CategoryDirectory({
  active = true,
  surface = 'page',
}: Readonly<{ active?: boolean; surface?: 'page' | 'drawer' }>) {
  const t = useTranslations('SettingsSections.Categories');
  const currentUser = useRequiredCurrentUser();
  const categories = useCategories();
  const [usedCategoryKeys, setUsedCategoryKeys] = useState<string[]>([]);
  const { openModal } = useModalState();
  const scopeName = useId();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'group' | 'system'>('all');
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setLoadState('loading');
    try {
      const result = await getCategoryManagementAction();
      if (id !== requestId.current) return;
      if (result.data) {
        useReferenceDataStore.getState().refreshCategories(result.data.categories);
        setUsedCategoryKeys(result.data.usedCategoryKeys);
        setLoadState('ready');
      } else setLoadState('error');
    } catch {
      if (id === requestId.current) setLoadState('error');
    }
  }, []);
  useEffect(() => {
    if (!active) {
      requestId.current += 1;
      return;
    }
    const timer = window.setTimeout(() => {
      refresh().catch(() => undefined);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [active, refresh]);

  const { customCategories, systemCategories } = useMemo(() => {
    const groupId = currentUser.group_id;
    const custom = categories
      .filter((cat) => cat.group_id === groupId)
      .sort((a, b) => a.label.localeCompare(b.label));
    const system = categories
      .filter((cat) => isSystemCategory(cat))
      .sort((a, b) => a.label.localeCompare(b.label));

    return { customCategories: custom, systemCategories: system };
  }, [categories, currentUser.group_id]);

  const usedSet = useMemo(
    () => new Set(loadState === 'ready' ? usedCategoryKeys : []),
    [loadState, usedCategoryKeys]
  );
  const drawer = surface === 'drawer';
  const heading = (title: string) => <h2 className="text-base font-semibold">{title}</h2>;
  const normalizedQuery = query
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  const matches = (category: { label: string }) =>
    category.label
      .normalize('NFD')
      .replaceAll(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .includes(normalizedQuery);
  const visibleCustom = filter === 'system' ? [] : customCategories.filter(matches);
  const visibleSystem = filter === 'group' ? [] : systemCategories.filter(matches);
  const hasResults = visibleCustom.length > 0 || visibleSystem.length > 0;
  const filterOptions = [
    {
      value: 'all' as const,
      label: t('allFilter'),
      count: customCategories.length + systemCategories.length,
    },
    { value: 'group' as const, label: t('groupFilter'), count: customCategories.length },
    { value: 'system' as const, label: t('systemFilter'), count: systemCategories.length },
  ];

  const toolbar = (
    <div className={drawer ? 'shrink-0 space-y-3 border-b border-border px-4 pb-3' : 'space-y-3'}>
      <div className="flex min-w-0 items-center gap-2">
        <ModalSearchInput
          value={query}
          onChange={setQuery}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
        />
        <button
          type="button"
          onClick={(event) => {
            focusModalOpener(event.currentTarget);
            openModal('category');
          }}
          aria-label={t('addLabel')}
          className="flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-2.5 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-4" aria-hidden />
          {!drawer ? t('addShort') : null}
        </button>
      </div>
      <fieldset className="m-0 flex min-w-0 gap-1 rounded-xl border-0 bg-muted p-1">
        <legend className="sr-only">{t('filterLabel')}</legend>
        {filterOptions.map((option) => (
          <label
            key={option.value}
            className="relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg px-1 text-sm font-medium has-checked:bg-background has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={`category-scope-${scopeName}`}
              value={option.value}
              checked={filter === option.value}
              onChange={() => setFilter(option.value)}
              className="peer sr-only"
            />
            <span>{option.label}</span>
            <span className="tabular-nums text-muted-foreground">{option.count}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
  const results = (
    <>
      {loadState === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('loading')}
        </p>
      ) : null}
      {loadState === 'error' ? (
        <div role="alert">
          <p>{categories.length ? t('refreshError') : t('loadError')}</p>
          <button
            type="button"
            onClick={() => refresh().catch(() => undefined)}
            className="min-h-11 underline"
          >
            {t('retry')}
          </button>
        </div>
      ) : null}
      {loadState === 'ready' && !hasResults ? (
        <p role="status" className={s.emptyHint}>
          {t(
            normalizedQuery
              ? 'noResults'
              : filter === 'group'
                ? 'emptyCustom'
                : filter === 'system'
                  ? 'emptySystem'
                  : 'emptyCatalog'
          )}
        </p>
      ) : null}
      {visibleCustom.length > 0 ? (
        <ModalSection {...(drawer ? { title: t('customTitle') } : {})} className="shrink-0">
          {!drawer ? heading(t('customTitle')) : null}
          <div className={s.sectionCard}>
            {visibleCustom.map((category, index) => {
              const isUsed = usedSet.has(category.key);
              const isLast = index === visibleCustom.length - 1;

              return (
                <SettingsRow
                  key={category.id}
                  bareIcon
                  wrapLabel
                  icon={
                    <CategoryBadge
                      categoryKey={category.icon}
                      color={category.color}
                      size="xs"
                      className="size-8 rounded-lg"
                    />
                  }
                  label={category.label}
                  onClick={(event) => {
                    focusModalOpener(event.currentTarget);
                    openModal('category', category.id);
                  }}
                  divider={!isLast}
                  trailing={
                    isUsed ? (
                      <Badge variant="secondary" className="shrink-0 text-xs font-medium">
                        {t('inUseBadge')}
                      </Badge>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        </ModalSection>
      ) : null}

      {visibleSystem.length > 0 ? (
        <ModalSection {...(drawer ? { title: t('systemTitle') } : {})} className="shrink-0">
          {!drawer ? heading(t('systemTitle')) : null}
          <div className={s.sectionCard}>
            {visibleSystem.map((category, index) => {
              const isLast = index === visibleSystem.length - 1;

              return (
                <SettingsRow
                  key={category.id}
                  bareIcon
                  wrapLabel
                  icon={
                    <CategoryBadge
                      categoryKey={category.icon}
                      color={category.color}
                      size="xs"
                      className="size-8 rounded-lg"
                    />
                  }
                  label={category.label}
                  showChevron={false}
                  divider={!isLast}
                  trailing={<Tag className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                />
              );
            })}
          </div>
        </ModalSection>
      ) : null}
    </>
  );
  return (
    <>
      {toolbar}
      {drawer ? (
        <ModalBody className="flex flex-col gap-5 pb-4">{results}</ModalBody>
      ) : (
        <div className="flex min-w-0 flex-col gap-5">{results}</div>
      )}
    </>
  );
}
