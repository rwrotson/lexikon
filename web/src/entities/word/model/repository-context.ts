import { createRequiredContext } from '@/shared/lib/react';

import type { WordRepository } from './repository';

const { Provider, useValue } = createRequiredContext<WordRepository>('WordRepositoryContext');

/** Provides the word repository; the application wires the HTTP adapter here. */
export const WordRepositoryProvider = Provider;

/** Returns the word repository from the nearest provider. */
export const useWordRepository = useValue;
