import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Spinner } from './spinner';

describe('Spinner', () => {
  it('announces its label', () => {
    render(<Spinner label="Loading notes" />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading notes');
  });
});
