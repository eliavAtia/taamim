const creationVerse = [
  'בְּרֵאשִׁ֖ית', 'בָּרָ֣א', 'אֱלֹהִ֑ים', 'אֵ֥ת', 'הַשָּׁמַ֖יִם', 'וְאֵ֥ת', 'הָאָֽרֶץ׃',
];

export const VERSE_EXAMPLES: Record<string, { words: string[]; matches: number[]; source: string }> = {
  'תרחא': { words: creationVerse, matches: [0, 4], source: 'בראשית א׳, א׳' },
  'אתנח': { words: creationVerse, matches: [2], source: 'בראשית א׳, א׳' },
  'סוף פסוק': { words: creationVerse, matches: [6], source: 'בראשית א׳, א׳' },
};
