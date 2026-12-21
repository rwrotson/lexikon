import { useQuery } from '@tanstack/react-query';

import { wordQueries } from './queries';
import { useWordRepository } from './repository-context';

/** Languages of the saved words, largest first; empty until the overview loads or if it fails. */
export function useOwnLanguages(): readonly string[] {
  const overview = useQuery(wordQueries.overview(useWordRepository()));
  return overview.data?.languages.map(({ language }) => language) ?? [];
}
