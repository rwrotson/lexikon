import { describe, expect, it } from 'vitest';

import { suggestTags } from './suggest';

const tags = ['travel', 'verbs', 'Food'];

describe('suggestTags', () => {
  it('completes the last tag and leaves out the ones already typed', () => {
    expect(suggestTags(tags, 'travel, ve')).toEqual(['travel, ve', 'travel, verbs']);
    expect(suggestTags(tags, 'food,')).toEqual(['food,', 'food, travel', 'food, verbs']);
  });

  it('puts an existing tag typed in full without a duplicate', () => {
    expect(suggestTags(tags, 'verbs')).toEqual(['verbs']);
    expect(suggestTags(tags, '')).toEqual(tags);
  });
});
