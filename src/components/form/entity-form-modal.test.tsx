import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { z } from 'zod';
import { EntityFormModal } from './entity-form-modal';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const schema = z.object({ name: z.string().min(1, 'Required') });

function TestHarness({
  autoRootError = true,
  withDeletion = false,
  rootError,
}: {
  autoRootError?: boolean;
  withDeletion?: boolean;
  rootError?: string;
}) {
  return (
    <EntityFormModal
      isOpen
      onClose={() => {}}
      title="Test modal"
      schema={schema}
      defaultValues={{ name: rootError ? 'seed' : '' }}
      resetValues={{ name: rootError ? 'seed' : '' }}
      autoRootError={autoRootError}
      onSubmit={async (_, form) => {
        if (rootError) {
          form.setError('root', { message: rootError });
        }
      }}
      {...(withDeletion
        ? {
            deletion: {
              enabled: true,
              title: 'Delete item',
              message: 'Are you sure?',
              confirmText: 'Delete',
              cancelText: 'Cancel',
              onDelete: vi.fn(async () => {}),
              onVerify: async () => ({ status: 'uncertain' as const }),
              testId: 'entity-form-delete',
            },
          }
        : {})}
      footer={(_, __, { openDeleteDialog }) => (
        <>
          <button type="submit">Save</button>
          {openDeleteDialog ? (
            <button type="button" onClick={openDeleteDialog}>
              Open delete
            </button>
          ) : null}
        </>
      )}
    >
      {() => <input aria-label="Name" defaultValue="" readOnly />}
    </EntityFormModal>
  );
}

describe('EntityFormModal template defaults', () => {
  it('renders auto root error banner by default after submit failure', async () => {
    const user = userEvent.setup();
    render(<TestHarness rootError="Root failure" />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Root failure');
  });

  it('hides root error banner when autoRootError is false', async () => {
    const user = userEvent.setup();
    render(<TestHarness autoRootError={false} rootError="Root failure" />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens delete confirmation from header action', async () => {
    const user = userEvent.setup();
    render(<TestHarness withDeletion />);
    await user.click(screen.getByTestId('entity-form-delete'));
    expect(screen.getByText('Are you sure?')).toBeInTheDocument();
  });
});

it('preserves edited fields when optimistic data is rolled back', async () => {
  const user = userEvent.setup();
  const view = (name: string) => (
    <EntityFormModal
      isOpen
      onClose={() => {}}
      title="Draft"
      schema={schema}
      defaultValues={{ name }}
      resetValues={{ name }}
      onSubmit={async () => {}}
    >
      {(form) => <input aria-label="Editable name" {...form.register('name')} />}
    </EntityFormModal>
  );
  const { rerender } = render(view('Original'));
  const input = screen.getByLabelText('Editable name');
  await user.clear(input);
  await user.type(input, 'User draft');
  rerender(view('Rolled back server value'));
  expect(input).toHaveValue('User draft');
});

it('keeps validation errors visible after submitting a pristine form', async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  render(
    <EntityFormModal
      isOpen
      onClose={() => {}}
      title="Validate"
      schema={schema}
      defaultValues={{ name: '' }}
      resetValues={{ name: '' }}
      onSubmit={submit}
      footer={() => <button type="submit">Save</button>}
    >
      {(form) => (
        <>
          <input aria-label="Name" {...form.register('name')} />
          {form.formState.errors.name?.message ? (
            <p role="alert">{form.formState.errors.name.message}</p>
          ) : null}
        </>
      )}
    </EntityFormModal>
  );
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Required');
  expect(submit).not.toHaveBeenCalled();
});

it('unlocks the form after an unexpected rejection and keeps the draft', async () => {
  const user = userEvent.setup();
  render(
    <EntityFormModal
      isOpen
      onClose={() => {}}
      title="Failure"
      schema={schema}
      defaultValues={{ name: 'Draft' }}
      onSubmit={async () => {
        throw new Error('database failure');
      }}
      footer={(_, pending) => (
        <button disabled={pending} type="submit">
          Save
        </button>
      )}
    >
      {(form) => <input aria-label="Draft" {...form.register('name')} />}
    </EntityFormModal>
  );
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('error');
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(screen.getByLabelText('Draft')).toHaveValue('Draft');
});

it('releases React Hook Form submitting state after a timeout without erasing the draft', async () => {
  vi.useFakeTimers();
  try {
    render(
      <EntityFormModal
        isOpen
        onClose={() => {}}
        title="Timeout"
        schema={schema}
        defaultValues={{ name: 'Keep me' }}
        onSubmit={() => new Promise(() => {})}
        footer={(_, pending) => (
          <button disabled={pending} type="submit">
            Save
          </button>
        )}
      >
        {(form) => <input aria-label="Preserved draft" {...form.register('name')} />}
      </EntityFormModal>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(25_000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('timeout');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByLabelText('Preserved draft')).toHaveValue('Keep me');
  } finally {
    vi.useRealTimers();
  }
});

it('locks an entity after an uncertain deletion and closes only after verification confirms it', async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const onDelete = vi
    .fn()
    .mockResolvedValueOnce({ status: 'uncertain' })
    .mockResolvedValueOnce({ status: 'confirmed' });
  const onVerify = vi.fn().mockResolvedValueOnce({ status: 'uncertain' });
  render(
    <EntityFormModal
      isOpen
      onClose={onClose}
      title="Delete safely"
      schema={schema}
      defaultValues={{ name: 'Draft' }}
      onSubmit={async () => {}}
      deletion={{ enabled: true, title: 'Delete', message: 'Sure?', onDelete, onVerify }}
      footer={(_, __, { openDeleteDialog }) => (
        <button type="button" onClick={openDeleteDialog}>
          Delete entity
        </button>
      )}
    >
      {(form) => <input aria-label="Entity name" {...form.register('name')} />}
    </EntityFormModal>
  );

  await user.click(screen.getByRole('button', { name: 'Delete entity' }));
  await user.click(screen.getByRole('button', { name: 'confirm' }));
  expect(onDelete).toHaveBeenCalledOnce();
  expect(await screen.findByRole('button', { name: 'verifyOutcome' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'cancel' })).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'verifyOutcome' }));
  expect(onVerify).toHaveBeenCalledOnce();
  expect(await screen.findByRole('button', { name: 'retry' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'retry' }));
  expect(onDelete).toHaveBeenCalledTimes(2);
  expect(onClose).toHaveBeenCalledOnce();
});

it('shows recovery instead of editable defaults when loading the original entity fails', () => {
  const retry = vi.fn();
  render(
    <EntityFormModal
      isOpen
      onClose={() => {}}
      title="Unavailable"
      schema={schema}
      defaultValues={{ name: 'Incorrect default' }}
      loadFailed
      onRetryLoad={retry}
      onSubmit={async () => {}}
    >
      {(form) => <input aria-label="Entity" {...form.register('name')} />}
    </EntityFormModal>
  );
  expect(screen.getByRole('alert')).toHaveTextContent('loadError');
  expect(screen.queryByLabelText('Entity')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'retry' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('resets raw inputs and submits only the parsed output to the payload handler', async () => {
  const user = userEvent.setup();
  const converted = z.object({
    amount: z.string().regex(/^\d+$/).transform(Number),
    enabled: z.boolean().default(false),
  });
  const submit = vi.fn<(value: z.output<typeof converted>) => void>();
  const defaults = { amount: '003' };
  const show = (amount: string) => (
    <EntityFormModal
      isOpen
      onClose={() => {}}
      title="Transformed form"
      schema={converted}
      defaultValues={defaults}
      resetValues={{ amount }}
      onSubmit={async (valid) => submit(valid)}
      footer={() => <button type="submit">Save</button>}
    >
      {(form) => <input aria-label="Amount" {...form.register('amount')} />}
    </EntityFormModal>
  );
  const { rerender } = render(show('007'));
  expect(screen.getByLabelText('Amount')).toHaveValue('007');
  rerender(show('012'));
  expect(screen.getByLabelText('Amount')).toHaveValue('012');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(submit).toHaveBeenCalledExactlyOnceWith({ amount: 12, enabled: false });
  expect(screen.getByLabelText('Amount')).toHaveValue('012');
});

describe('dirty drafts', () => {
  function DraftHarness({
    onClose,
    onSubmit = async () => {},
  }: {
    onClose: () => void;
    onSubmit?: Parameters<typeof EntityFormModal<{ name: string }>>[0]['onSubmit'];
  }) {
    return (
      <EntityFormModal
        isOpen
        protectUnsavedChanges
        onClose={onClose}
        title="Draft"
        schema={schema}
        defaultValues={{ name: 'Initial' }}
        onSubmit={onSubmit}
        footer={(_, pending, { requestClose }) => (
          <>
            <button type="button" onClick={requestClose}>
              Cancel
            </button>
            <button type="submit" disabled={pending}>
              Save
            </button>
          </>
        )}
      >
        {(form) => <input aria-label="Draft description" {...form.register('name')} />}
      </EntityFormModal>
    );
  }

  it('lets a pristine form close immediately', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<DraftHarness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByText('discardTitle')).not.toBeInTheDocument();
  });

  it('keeps fields mounted, defaults to keep editing and only discards on explicit confirmation', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<DraftHarness onClose={onClose} />);

    const draft = screen.getByRole('textbox', { name: 'Draft description' });
    await user.type(draft, ' Edited');
    await user.click(screen.getByRole('button', { name: 'closeDialog' }));

    const keep = screen.getByRole('button', { name: 'continueEditing' });
    expect(keep).toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('discardTitle');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(draft).toHaveValue('Initial Edited');
    expect(screen.getByRole('button', { name: 'closeDialog' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'discardConfirm' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('blocks exit while sending and never treats an uncertain operation as an unsaved draft', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const pending = new Promise<void>(() => {});
    const onSubmit = vi.fn(() => pending);
    const { rerender } = render(<DraftHarness onClose={onClose} onSubmit={onSubmit} />);
    await user.type(screen.getByRole('textbox'), ' Edited');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('discardTitle')).not.toBeInTheDocument();

    // A remount after a request may restore the operation without an inline error yet.
    const restored = Object.assign(async () => {}, {
      recoveryState: 'verify' as const,
      verifyPending: vi.fn(async () => {}),
    });
    rerender(<DraftHarness key="restored" onClose={onClose} onSubmit={restored} />);
    expect(screen.getByRole('status')).toHaveTextContent('outcomeUnknown');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'verifyOutcome' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'closeDialog' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByText('discardTitle')).not.toBeInTheDocument();
  });
});

it('fits even a primary form sheet when the visual viewport shrinks', async () => {
  const visual = new EventTarget() as EventTarget & { height: number; offsetTop: number };
  visual.height = window.innerHeight;
  visual.offsetTop = 0;
  vi.stubGlobal('visualViewport', visual);
  try {
    const view = render(<TestHarness />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.style.getPropertyValue('--sheet-keyboard-inset')).toBe('0px');
    await act(async () => {
      visual.height = 420;
      visual.offsetTop = 22;
      visual.dispatchEvent(new Event('resize'));
    });
    expect(dialog.style.getPropertyValue('--sheet-viewport-height')).toBe('420px');
    expect(dialog.style.getPropertyValue('--sheet-keyboard-inset')).toBe(
      `${Math.max(0, window.innerHeight - 442)}px`
    );
    view.unmount();
    expect(dialog.style.getPropertyValue('--sheet-viewport-height')).toBe('');
  } finally {
    vi.unstubAllGlobals();
  }
});
