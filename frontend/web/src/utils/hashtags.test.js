import { describe, it, expect } from 'vitest';
import { splitHashtags } from './hashtags';

describe('splitHashtags', () => {
  it('splits text and hashtags in order, tags lowercased', () => {
    expect(splitHashtags('Golden hour #Sunset at #the_beach!')).toEqual([
      { text: 'Golden hour ' },
      { text: '#Sunset', tag: 'sunset' },
      { text: ' at ' },
      { text: '#the_beach', tag: 'the_beach' },
      { text: '!' },
    ]);
  });

  it('handles text without tags, empty text and a lone #', () => {
    expect(splitHashtags('no tags here')).toEqual([{ text: 'no tags here' }]);
    expect(splitHashtags('')).toEqual([]);
    expect(splitHashtags(null)).toEqual([]);
    expect(splitHashtags('price # 5')).toEqual([{ text: 'price # 5' }]);
  });
});
