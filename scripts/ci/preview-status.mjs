import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const context = 'netlify/wealthpillar/deploy-preview';
export function previewStatus(statuses, pr) {
  const match = statuses.find((status) => status.context === context);
  if (!match) return 'pending';
  if (match.creator?.id !== 40209326) return 'failed'; // netlify[bot]
  if (match.state === 'pending') return 'pending';
  if (match.state !== 'success') return 'failed';
  try {
    const url = new URL(match.target_url);
    return url.origin === `https://deploy-preview-${pr}--wealthpillar.netlify.app`
      ? 'ready'
      : 'failed';
  } catch {
    return 'failed';
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { PR_HEAD_SHA, PR_NUMBER, GITHUB_REPOSITORY, GITHUB_API_URL, GH_TOKEN } = process.env;
  if (
    !/^[a-f0-9]{40}$/.test(PR_HEAD_SHA ?? '') ||
    !/^\d+$/.test(PR_NUMBER ?? '') ||
    !GH_TOKEN ||
    !GITHUB_REPOSITORY ||
    !GITHUB_API_URL
  ) {
    throw new Error('Missing PR preview verification inputs');
  }
  const endpoint = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/commits/${PR_HEAD_SHA}/statuses?per_page=100`;
  const deadline = Date.now() + 300_000;
  do {
    const response = await fetch(endpoint, {
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`GitHub commit status read failed: ${response.status}`);
    const status = previewStatus(await response.json(), PR_NUMBER);
    if (status === 'ready') {
      process.stdout.write(
        'Netlify reported the expected PR preview ready for this exact head SHA.\n'
      );
      break;
    }
    if (status === 'failed')
      throw new Error('Netlify did not validate the expected isolated deploy preview');
    if (Date.now() >= deadline)
      throw new Error('Timed out waiting for Netlify deploy preview on the PR head');
    await sleep(10_000);
  } while (true);
}
