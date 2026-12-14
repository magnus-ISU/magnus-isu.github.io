// The in-place editor for one line of a sheet (or a few: a list item with its
// continuations, a table): a plain-text contenteditable showing the line's
// markdown, with "**bold**" and "*italic*" shown so, markers and all. The
// sheet decides what a key does; this is just the DOM side.

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function highlight(text) {
	const html = esc(text)
		.replace(/\*\*(.+?)\*\*/g, '<strong>**$1**</strong>')
		.replace(/(?<![*\w])\*(?!\*)([^*\n]+?)\*(?!\*)/g, '<em>*$1*</em>');
	// A trailing newline needs something after it to show as a line.
	return text.endsWith('\n') ? `${html}<br>` : html;
}

export function createEditor(tag, text) {
	const ed = document.createElement(tag);
	ed.className = 'line-editor';
	ed.contentEditable = 'plaintext-only';
	// Older browsers without plaintext-only fall back to plain contenteditable.
	if (ed.contentEditable !== 'plaintext-only') ed.contentEditable = 'true';
	ed.spellcheck = false;
	ed.innerHTML = highlight(text);
	return ed;
}

export const editorText = (ed) => ed.textContent;

// The caret as an offset into the text, or null when it is not in `ed`.
export function getCaret(ed, end = false) {
	const sel = window.getSelection();
	if (!sel?.rangeCount) return null;
	const r = sel.getRangeAt(0);
	if (!ed.contains(r.startContainer)) return null;
	const pre = document.createRange();
	pre.selectNodeContents(ed);
	if (end) pre.setEnd(r.endContainer, r.endOffset);
	else pre.setEnd(r.startContainer, r.startOffset);
	return pre.toString().length;
}

export function setCaret(ed, offset) {
	const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
	let left = Math.max(0, offset);
	let node;
	const r = document.createRange();
	while ((node = walker.nextNode())) {
		if (left <= node.length) {
			r.setStart(node, left);
			break;
		}
		left -= node.length;
	}
	if (!node) {
		r.selectNodeContents(ed);
		r.collapse(false);
	}
	r.collapse(true);
	const sel = window.getSelection();
	sel.removeAllRanges();
	sel.addRange(r);
}

// Show the text as typed, highlighted again, keeping the caret where it was.
export function rehighlight(ed) {
	const off = getCaret(ed);
	ed.innerHTML = highlight(ed.textContent);
	if (off !== null) setCaret(ed, off);
}

// Replace the text, with the caret at `caret`.
export function setText(ed, text, caret) {
	ed.innerHTML = highlight(text);
	setCaret(ed, caret);
}

// Where the caret is: on the first or last row the text wraps to, and across.
export function caretRows(ed) {
	const off = getCaret(ed);
	const all = document.createRange();
	all.selectNodeContents(ed);
	const rects = [...all.getClientRects()].filter((r) => r.height);
	const box = ed.getBoundingClientRect();
	if (off === null || !rects.length) return { atTop: true, atBottom: true, x: box.left };
	const sel = window.getSelection();
	const r = sel.getRangeAt(0).cloneRange();
	r.collapse(true);
	const mark = document.createElement('span');
	mark.textContent = '​';
	r.insertNode(mark);
	const m = mark.getBoundingClientRect();
	mark.remove();
	ed.normalize();
	setCaret(ed, off);
	const lh = m.height || parseFloat(getComputedStyle(ed).lineHeight) || 20;
	const top = Math.min(...rects.map((x) => x.top));
	const bottom = Math.max(...rects.map((x) => x.bottom));
	return { atTop: m.top < top + lh / 2, atBottom: m.bottom > bottom - lh / 2, x: m.left };
}

// Put the caret at a point on screen, if the point is over the text.
export function caretAtPoint(ed, x, y) {
	let node, offset;
	if (document.caretPositionFromPoint) {
		const p = document.caretPositionFromPoint(x, y);
		node = p?.offsetNode;
		offset = p?.offset;
	} else if (document.caretRangeFromPoint) {
		const r = document.caretRangeFromPoint(x, y);
		node = r?.startContainer;
		offset = r?.startOffset;
	}
	if (!node || !ed.contains(node)) return false;
	const pre = document.createRange();
	pre.selectNodeContents(ed);
	pre.setEnd(node, offset);
	setCaret(ed, pre.toString().length);
	return true;
}

// The top and bottom of the text's first and last rows.
export function textRows(ed) {
	const all = document.createRange();
	all.selectNodeContents(ed);
	const rects = [...all.getClientRects()].filter((r) => r.height);
	const box = ed.getBoundingClientRect();
	if (!rects.length) return { top: box.top + box.height / 2, bottom: box.top + box.height / 2 };
	return { top: rects[0].top + rects[0].height / 2, bottom: rects.at(-1).top + rects.at(-1).height / 2 };
}
