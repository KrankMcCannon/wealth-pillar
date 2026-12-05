'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout';
import { Button, Input } from '@/components/ui';
import { usePageHeader } from '@/hooks/use-page-header';
import { useRouter } from '@/i18n/routing';
import {
  changeMemberTransferDestinationAction,
  sendToMemberAction,
} from '@/features/transactions/actions/member-transfer-actions';
import {
  findPendingFinancialSlot,
  PendingFinancialSlotOccupiedError,
  runPendingFinancialOperation,
  verifyRegisteredFinancialOperation,
  type PendingFinancialSlot,
} from '@/lib/utils/pending-financial-operations';
import {
  sendToMemberKind,
  type MemberTransferInput,
  type MemberTransferOptions,
  type MemberTransferReceipt,
} from '@/lib/types/member-transfer';

const slot = 'member-transfer-send';
const selectClass =
  'min-h-11 w-full rounded-md border border-control bg-input px-3 text-foreground';

export function MemberTransfersContent({
  options,
  scope,
}: Readonly<{ options: MemberTransferOptions; scope: string }>) {
  const t = useTranslations('MemberTransfers');
  const router = useRouter();
  const locale = useLocale();
  const eur = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  usePageHeader({ title: t('title'), backHref: '/transactions' });
  const [recipientId, setRecipient] = useState('');
  const [sourceAccountId, setSource] = useState('');
  const [amount, setAmount] = useState('');
  const [receivingSelection, setReceivingSelection] = useState<string | null>(null);
  const [intent, setIntent] = useState<MemberTransferInput | null>(null);
  const [pending, setPending] = useState<PendingFinancialSlot | null>(null);
  const [registryReady, setRegistryReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [receiveNotice, setReceiveNotice] = useState('');
  const [receipt, setReceipt] = useState<MemberTransferReceipt | null>(null);
  const locked = useRef(false);
  const confirmHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    findPendingFinancialSlot(scope, slot)
      .then((operation) => {
        if (!current) return;
        setPending(operation ?? null);
        setRegistryReady(true);
      })
      .catch(() => {
        if (current) setNotice(t('registryUnavailable'));
      });
    return () => {
      current = false;
    };
  }, [scope, t]);

  useEffect(() => {
    if (intent) confirmHeading.current?.focus();
  }, [intent]);

  function prepare(event: React.FormEvent) {
    event.preventDefault();
    const clean = amount.trim().replace(',', '.');
    if (
      !/^\d{1,13}(?:\.\d{1,2})?$/.test(clean) ||
      Number(clean) <= 0 ||
      !options.accounts.some((a) => a.id === sourceAccountId) ||
      !options.recipients.some((r) => r.id === recipientId)
    ) {
      setNotice(t('invalid'));
      return;
    }
    const [whole, fraction = ''] = clean.split('.');
    const normalized = `${BigInt(whole!)}.${fraction.padEnd(2, '0')}`;
    setReceipt(null);
    setNotice('');
    setIntent({ recipientId, sourceAccountId, amount: normalized });
  }

  async function send() {
    if (!intent || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const result = await runPendingFinancialOperation(
        scope,
        sendToMemberKind,
        [intent],
        (id) => sendToMemberAction(intent, id),
        undefined,
        slot
      );
      if (result.data) {
        setReceipt(result.data);
        setPending(null);
        setIntent(null);
        setAmount('');
        setNotice('');
        router.refresh();
      } else {
        const uncertain = result.errorCode === 'OUTCOME_UNKNOWN';
        setPending(uncertain ? ((await findPendingFinancialSlot(scope, slot)) ?? null) : null);
        setNotice(t(uncertain ? 'uncertain' : 'unavailable'));
        if (!uncertain) setIntent(null);
      }
    } catch (error) {
      const saved =
        error instanceof PendingFinancialSlotOccupiedError
          ? error.operation
          : await findPendingFinancialSlot(scope, slot).catch(() => undefined);
      setPending(saved ?? null);
      setNotice(t('uncertain'));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function verify() {
    if (!pending || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const verified = await verifyRegisteredFinancialOperation<MemberTransferReceipt>(pending);
      if (verified.status === 'committed') {
        setPending(null);
        setIntent(null);
        setAmount('');
        setReceipt(verified.result.data);
        setNotice(verified.result.data ? '' : t('unavailable'));
        router.refresh();
      } else {
        setNotice(t('uncertain'));
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function changeDestination(value: string | null) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setReceiveNotice('');
    try {
      const result = await changeMemberTransferDestinationAction(value);
      setReceiveNotice(
        t(
          result.data
            ? value
              ? 'receivingEnabled'
              : 'receivingDisabled'
            : result.errorCode === 'OUTCOME_UNKNOWN'
              ? 'settingsUncertain'
              : 'unavailable'
        )
      );
      if (result.data) {
        setReceivingSelection(null);
        router.refresh();
      }
    } catch {
      setReceiveNotice(t('settingsUncertain'));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const receiving = receivingSelection ?? options.receivingAccountId ?? '';
  const canSend = options.accounts.length > 0 && options.recipients.length > 0;
  return (
    <HomeDashboardMain id="main-member-transfers" className="gap-8">
      <section aria-labelledby="send-heading" className="space-y-3">
        <h2 id="send-heading" className="text-lg font-semibold">
          {t('send')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('noBankTransfer')}</p>
        {!canSend && !intent && (
          <p>{t(options.accounts.length ? 'noRecipients' : 'noOwnAccount')}</p>
        )}
        {pending && (
          <Button variant="outline" type="button" disabled={busy} onClick={verify}>
            {t('verify')}
          </Button>
        )}
        {canSend && !intent && (
          <form onSubmit={prepare} className="grid gap-3">
            <label className="grid gap-1">
              {t('recipient')}
              <select
                className={selectClass}
                value={recipientId}
                onChange={(e) => setRecipient(e.target.value)}
                required
              >
                <option value="">{t('chooseRecipient')}</option>
                {options.recipients.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              {t('source')}
              <select
                className={selectClass}
                value={sourceAccountId}
                onChange={(e) => setSource(e.target.value)}
                required
              >
                <option value="">{t('chooseSource')}</option>
                {options.accounts.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              {t('amount')}
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                maxLength={16}
              />
            </label>
            <Button type="submit" disabled={!registryReady || busy}>
              {t(pending ? 'verifyOrRetry' : 'review')}
            </Button>
          </form>
        )}
        {intent && (
          <div className="grid gap-2 rounded-xl border border-border p-3">
            <h3 ref={confirmHeading} tabIndex={-1} className="font-semibold">
              {t('confirmTitle')}
            </h3>
            <p>
              {t('summary', {
                amount: eur.format(Number(intent.amount)),
                senderAccount:
                  options.accounts.find((a) => a.id === intent.sourceAccountId)?.name ??
                  t('source'),
                recipient:
                  options.recipients.find((r) => r.id === intent.recipientId)?.name ??
                  t('recipient'),
              })}
            </p>
            <Button type="button" disabled={busy} onClick={send}>
              {t(pending ? 'retrySame' : 'confirm')}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setIntent(null)}>
              {t('back')}
            </Button>
          </div>
        )}
        <p role="status">
          {receipt
            ? t('recorded', {
                amount: eur.format(Number(receipt.amount)),
                date: dateFormat.format(new Date(receipt.date)),
              })
            : notice}
        </p>
      </section>
      <section aria-labelledby="receive-heading" className="space-y-3">
        <h2 id="receive-heading" className="text-lg font-semibold">
          {t('receive')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('consent')}</p>
        <p>{t(options.receivingAccountId ? 'receivingEnabled' : 'receivingDisabled')}</p>
        {options.accounts.length > 0 && (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (receiving) changeDestination(receiving);
            }}
          >
            <label className="grid gap-1">
              {t('destination')}
              <select
                className={selectClass}
                value={receiving}
                onChange={(e) => setReceivingSelection(e.target.value)}
                required
              >
                <option value="">{t('chooseDestination')}</option>
                {options.accounts.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="submit"
              disabled={busy || !receiving || options.receivingAccountId === receiving}
            >
              {t('allow')}
            </Button>
          </form>
        )}
        {options.receivingAccountId && (
          <Button
            variant="outline"
            type="button"
            disabled={busy}
            onClick={() => changeDestination(null)}
          >
            {t('revoke')}
          </Button>
        )}
        <p role="status">{receiveNotice}</p>
      </section>
    </HomeDashboardMain>
  );
}
