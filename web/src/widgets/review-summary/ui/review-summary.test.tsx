import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';

import { ReviewSummary } from './review-summary';

function renderSummary(repository: WordRepository): void {
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ReviewSummary startAction={<a href="/review">Start review</a>} />
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
}

describe('ReviewSummary', () => {
  it('counts waiting words and offers to start', async () => {
    renderSummary(createFakeWordRepository([makeWord({ id: '1' })]));

    expect(await screen.findByText('0 words to repeat and 1 new word to learn.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Start review' })).toBeVisible();
  });

  it('says when everything is reviewed', async () => {
    renderSummary(createFakeWordRepository());

    expect(await screen.findByText(/All caught up/)).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    const repository = createFakeWordRepository();
    vi.spyOn(repository, 'queue').mockRejectedValueOnce(new Error('offline'));
    renderSummary(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the review queue');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/All caught up/)).toBeVisible();
  });
});
