import { getRouteApi, Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useCurrentUser } from '@/entities/session';
import { ReviewSession } from '@/widgets/review-session';

const route = getRouteApi('/_authenticated/review');

/** Review session; its words, language, and exercise can be preset in the URL. */
export function ReviewPage(): ReactNode {
  const { language, exercise, ids, difficult } = route.useSearch();
  const navigate = route.useNavigate();
  const preferences = useCurrentUser()?.preferences;
  return (
    <ReviewSession
      key={JSON.stringify([ids, difficult])}
      language={language}
      exercise={exercise}
      ids={ids}
      difficult={difficult}
      showSources={preferences?.showDictionarySources}
      showContextBeforeAnswer={preferences?.showReviewContextBeforeAnswer}
      onSetupChange={(setup) => {
        void navigate({
          search: (previous) => ({ ...previous, ...setup }),
          replace: true,
          resetScroll: false,
        });
      }}
      renderWordLink={(word) => (
        <Link to="/words/$wordId" params={{ wordId: word.id }}>
          {word.text}
        </Link>
      )}
    />
  );
}
