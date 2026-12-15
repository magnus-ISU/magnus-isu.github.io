// The pages a "## … :: Source" heading can name (see spellSources.js): spell
// lists ("Wizard Spells"), and classes ("Dashing Hero"), whose advanced and
// mastery moves a sheet reads. Kept apart from spellSources.js so that module
// runs outside Vite (the tests).
import { sourceFile } from './spellSources.js';

const pages = import.meta.glob('/src/lib/dw/homebrew/spells/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
});

const classes = import.meta.glob('/src/lib/dw/homebrew/classes/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
});

export const getSpellPage = (source) =>
	pages[`/src/lib/dw/homebrew/${sourceFile(source)}.md`] ??
	classes[`/src/lib/dw/homebrew/classes/${source.trim().replace(/\s+/g, '_')}.md`] ??
	null;
