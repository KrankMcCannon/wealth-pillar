import { test, expect } from './fixtures';

test.use({ viewport: { width: 390, height: 844 } });

test('shows the requested filter and pending feedback, then restores filters with browser history', async ({
  page,
}) => {
  await page.goto('/it/reports?preset=yearly');
  await expect(page.locator('#main-reports:visible')).toBeVisible();
  let releaseRequest!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseRequest = resolve;
  });
  await page.route('**/it/reports?*', async (route) => {
    if (route.request().url().includes('preset=monthly')) await gate;
    await route.continue();
  });
  const monthly = page.getByRole('button', { name: 'Questo mese', exact: true });
  try {
    await monthly.click();
    await expect(monthly).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Aggiornamento del rapporto…', { exact: true })).toBeVisible();
    await expect(page.locator('#main-reports:visible')).toHaveAttribute('aria-busy', 'true');
    await page.screenshot({ path: test.info().outputPath('reports-pending-mobile.png') });
  } finally {
    releaseRequest();
  }
  await expect(page).toHaveURL(/preset=monthly/);
  await expect(page.locator('#main-reports:visible')).not.toHaveAttribute('aria-busy', 'true');
  await page.goBack();
  await expect(page.getByRole('button', { name: '12 mesi', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await page.goForward();
  await expect(monthly).toHaveAttribute('aria-pressed', 'true');
});

test('offers last calendar year and opens empty dates in the current month', async ({ page }) => {
  await page.goto('/it/reports/comparison?preset=monthly');
  await page.getByRole('button', { name: 'Altro', exact: true }).click();
  await page.getByRole('button', { name: 'Anno scorso', exact: true }).click();
  await expect(page).toHaveURL(/preset=last_year/);
  await expect(page.getByText('Mesi o anni interi')).toBeVisible();
  const previousYear = new Date().getFullYear() - 1;
  await expect(page.getByRole('status').filter({ hasText: `${previousYear}` })).toContainText(
    `${previousYear}`
  );
  await page.getByRole('button', { name: 'Anno scorso', exact: true }).click();
  await page.getByRole('button', { name: 'Da: GG/MM/AAAA', exact: true }).click();
  const month = new Intl.DateTimeFormat('it', { month: 'long' }).format(new Date());
  await expect(page.getByRole('combobox', { name: 'Seleziona mese', exact: true })).toContainText(
    month
  );
});

test('shows custom dates and only fetches budget-period details on the cycles route', async ({
  page,
}) => {
  let detailRequests = 0;
  page.on('request', (request) => {
    if (request.headers()['next-action'] && request.postData()?.includes('2026-10-10'))
      detailRequests++;
  });
  await page.goto('/it/reports?preset=custom&customStart=2026-10-10&customEnd=2026-10-12');
  await expect(page.locator('#main-reports:visible')).toBeVisible();
  const timeFilters = page.getByRole('group', { name: 'Periodo del rapporto', exact: true });
  await expect(timeFilters.getByRole('button', { pressed: true })).toContainText('2026');
  await expect(page.getByRole('status').filter({ hasText: /10.*12.*2026/ })).toContainText(
    /10.*12.*2026/
  );
  expect(detailRequests).toBe(0);
  await page.screenshot({ path: test.info().outputPath('reports-custom-mobile.png') });
  const cycles = page.locator('#budget-periods');
  await page.getByRole('link', { name: 'Cicli budget' }).click();
  await expect(page).toHaveURL(/\/reports\/cycles\?/);
  await expect(cycles).toBeVisible();
  await expect.poll(() => detailRequests).toBe(1);
  await expect(
    page.getByText('Caricamento dei periodi budget…', { exact: true })
  ).not.toBeVisible();
  await expect(
    page.getByText('Periodi non disponibili. Riprova.', { exact: true })
  ).not.toBeVisible();
  await page.goBack();
  await expect(cycles).toHaveCount(0);
});

test('keeps report bounds on category drill-down and return', async ({ page }) => {
  await page.goto('/it/reports');
  await expect(page.getByRole('button', { name: 'Questo mese', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  const comparisonLink = page.getByRole('link', { name: 'Confronto spese per date' });
  await expect(comparisonLink).toHaveAttribute('href', '/it/reports/comparison?preset=monthly');
  await expect(page.getByRole('link', { name: 'Cicli budget' })).toHaveAttribute(
    'href',
    '/it/reports/cycles?preset=monthly'
  );
  const topExpenses = page.getByRole('region', { name: 'Dove spendi di più' });
  await expect(topExpenses).toBeVisible();
  await expect(topExpenses.getByText(/% delle spese/).first()).toBeVisible();
  await expect(topExpenses.getByRole('progressbar')).toHaveCount(0);
  const changes = page.getByRole('region', { name: 'Come sono cambiate le spese' });
  await expect(changes).toHaveCount(0);
  const summary = page.getByRole('region', { name: 'Saldo del periodo' });
  await expect(summary).toBeVisible();
  await expect(summary.getByRole('meter')).toHaveCount(0);
  await expect(
    summary.getByText('Uscite', { exact: true }).locator('..').getByText(/^-.*€/)
  ).toBeVisible();
  expect(
    await summary.evaluate((node) => {
      const comparison = document.querySelector('a[href*="/reports/comparison"]');
      return Boolean(
        comparison && node.compareDocumentPosition(comparison) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    })
  ).toBe(true);
  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page
    .getByRole('region', { name: 'Dove spendi di più' })
    .getByRole('link', { name: /E2E Food/ })
    .click();
  await expect(page).toHaveURL(/\/reports\/contributions\?/);
  await expect(page).toHaveURL(/category=[a-f0-9-]{36}/);
  await expect(page.getByText('Spesa netta', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/startDate=/);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Questo mese', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await comparisonLink.click();
  await expect(page).toHaveURL(/\/reports\/comparison\?/);
  await expect(changes.getByText('A pari giorni')).toBeVisible();
  const driver = changes.getByRole('link', { name: /^Movimenti di E2E Food,/ });
  // When the previous month is shorter, today's rows may deliberately be
  // outside the matched range. A fixed custom day always includes the seed.
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  await page.goto(`/it/reports/comparison?preset=custom&customStart=${day}&customEnd=${day}`);
  await expect(changes.getByText(/in più$/).first()).toBeVisible();
  await expect(changes).not.toContainText(/\+\s*\d/);
  const minimumContrast = await changes.evaluate((panel) => {
    const root = document.documentElement;
    const original = root.className;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data;
    };
    const luminance = (pixels: Uint8ClampedArray) => {
      const linear = (channel: number) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * linear(pixels[0]!) + 0.7152 * linear(pixels[1]!) + 0.0722 * linear(pixels[2]!)
      );
    };
    let minimum = Infinity;
    try {
      for (const dark of [false, true]) {
        root.classList.toggle('dark', dark);
        root.classList.toggle('light', !dark);
        const bg = luminance(rgba(getComputedStyle(panel).backgroundColor));
        for (const node of panel.querySelectorAll('h2, h3, h4, p, dt, dd, a')) {
          const fg = luminance(rgba(getComputedStyle(node).color));
          minimum = Math.min(minimum, (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05));
        }
      }
      return minimum;
    } finally {
      root.className = original;
    }
  });
  expect(minimumContrast).toBeGreaterThanOrEqual(4.5);
  const target = await driver.boundingBox();
  expect(target?.height).toBeGreaterThanOrEqual(44);
  await driver.click();
  await expect(page).toHaveURL(/\/reports\/contributions\?/);
  const drilldown = new URL(page.url());
  expect(drilldown.searchParams.get('startDate')).toBe(day);
  expect(drilldown.searchParams.get('endDate')).toBe(day);
  const expectedReturn = `/reports/comparison?preset=custom&customStart=${day}&customEnd=${day}`;
  expect(drilldown.searchParams.get('from')).toBe(expectedReturn);
  const back = page.getByRole('banner').getByRole('link', { name: 'Torna indietro' });
  await expect(back).toHaveAttribute('href', `/it${expectedReturn}`);
  await back.click();
  await expect(page).toHaveURL(new URL(`/it${expectedReturn}`, drilldown).href);
  await expect(changes).toBeVisible();
});
