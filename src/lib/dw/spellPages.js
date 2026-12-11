// The spell list pages, by the name a "## … :: Source" heading gives them
// (see spellSources.js). Kept apart from spellSources.js so that module runs
// outside Vite (the tests).
import { sourceFile } from './spellSources.js';

const pages = import.meta.glob('/src/lib/dw/homebrew/spells/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
});

export const getSpellPage = (source) =>
	pages[`/src/lib/dw/homebrew/${sourceFile(source)}.md`] ?? null;
