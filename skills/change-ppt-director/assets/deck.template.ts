import { defineDeck } from '@changeppt/core';
import opening from './scenes/opening.js';

export default defineDeck({
  id: 'my-changeppt-deck',
  title: {
    zh: '演讲标题（中文）',
    en: 'Presentation Title (English)',
  },
  defaultLocale: 'zh',
  locales: ['zh', 'en'],
  quality: 'balanced',
  scenes: [
    opening,
  ],
});
