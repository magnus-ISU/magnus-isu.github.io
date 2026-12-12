<script>
// Levelling up, one step per row: spend the EXP (or not), raise a stat at even
// levels, and take the advanced move that was clicked; a multiclass move also
// picks a move from another class. Nothing changes until Accept, and then all
// of it at once (see levelUp.js and the sheet page's acceptLevelUp).
import { untrack } from 'svelte';
import { loadClassRaw } from '$lib/dw/classLoader.js';
import {
	classMoves,
	expCost,
	multiclassOptions,
	parseMulticlass,
	raisesStat,
	STATS,
	statCap,
} from '$lib/dw/levelUp.js';
import { navigation } from '$lib/dw/navigation.js';
import { renderMarkdown } from '$lib/dw/renderMarkdown.js';

/**
 * @type {{
 *   move: { name: string, lines: string[] },
 *   level: number, exp: number | null, stats: Record<string, number>, clazz: string,
 *   onaccept: (choice: { spendExp?: boolean, stat?: string | null, toLevel?: number, noLevel?: boolean, extra: string[] | null }) => void,
 *   oncancel: () => void,
 * }}
 */
let { move, level, exp, stats, clazz, onaccept, oncancel } = $props();

// The level being reached: the next, unless edited (click it). What it costs,
// and which stat step it brings, go by it.
let target = $state(untrack(() => level + 1));
// Any level from 1 to 10, even the one you are at or lower.
const newLevel = $derived(Math.max(1, Math.min(10, Math.round(target) || level + 1)));
let editingLevel = $state(false);
const cost = $derived(expCost(newLevel));
const canAfford = $derived((exp ?? 0) >= cost);
let spendExp = $state(false);
$effect.pre(() => {
	spendExp = canAfford;
});

const statStep = $derived(raisesStat(newLevel));
const cap = $derived(statCap(newLevel));
const capped = (s) => (stats[s] ?? 0) >= cap;
const allCapped = $derived(STATS.every(capped));
let stat = $state(null);

// The playable classes, by name: "The Fighter" is "Fighter".
const classes = navigation
	.find((c) => c.category === 'Classes')
	.items.filter((i) => i.file?.startsWith('classes/') && !i.hidden)
	.map((entry) => ({ name: entry.title.replace(/^The\s+/i, ''), entry }));

const multi = $derived(
	parseMulticlass(
		move.lines.join('\n'),
		classes.map((c) => c.name),
	),
);
const fromClasses = $derived(
	multi
		? classes.filter((c) =>
				multi.classes ? multi.classes.includes(c.name) : c.name.toLowerCase() !== clazz.trim().toLowerCase(),
			)
		: [],
);

let choosing = $state(false);
let fromClass = $state.raw(null);
let options = $state.raw([]);
let extra = $state.raw(null); // { name, className, lines }

async function openClass(c) {
	fromClass = c;
	options = [];
	const raw = await loadClassRaw(c.entry);
	if (fromClass !== c || !raw) return;
	options = multiclassOptions(
		classMoves(raw),
		newLevel,
		multi.lower,
		classes.map((x) => x.name),
	);
}

function chooseMove(m) {
	extra = { name: m.name, className: fromClass.name, lines: m.lines };
	choosing = false;
}

const needsStat = $derived(statStep && !allCapped && !stat);
const legal = $derived(!needsStat && (!multi || !!extra));

const render = (lines) => renderMarkdown(lines.join('\n'));
const fmt = (n) => (n > 0 ? `+${n}` : `${n}`);

// Accept levels up. Without the stat it only looks disabled: clicking it then
// takes the move alone, without levelling up (no level, EXP or stat change).
function accept() {
	if (multi && !extra) return;
	if (needsStat) {
		onaccept({ noLevel: true, extra: extra?.lines ?? null });
		return;
	}
	onaccept({ spendExp, stat: statStep ? stat : null, toLevel: newLevel, extra: extra?.lines ?? null });
}

function focusSelect(el) {
	el.focus();
	el.select();
}

function onKeydown(e) {
	if (e.key === 'Escape') oncancel();
}
</script>

<svelte:window onkeydown={onKeydown} />

<div class="lu-backdrop" onclick={oncancel} role="presentation">
	<div
		class="lu-modal"
		onclick={(e) => e.stopPropagation()}
		onpointerdown={(e) => e.stopPropagation()}
		onkeydown={(e) => e.stopPropagation()}
		role="dialog"
		aria-modal="true"
		aria-labelledby="lu-title"
		tabindex="-1"
	>
		<h2 id="lu-title">
			Level {level} →
			{#if editingLevel}
				<input
					class="lu-level-input"
					type="number"
					min="1"
					max="10"
					bind:value={target}
					use:focusSelect
					onblur={() => {
						editingLevel = false;
						target = newLevel;
					}}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
					}}
				/>
			{:else}
				<button class="lu-level" title="Level up to a different level" onclick={() => (editingLevel = true)}>{newLevel}</button>
			{/if}
		</h2>

		<section class="lu-row">
			<h3 class="lu-label">EXP</h3>
			<div class="lu-halves">
				<button class="lu-btn" class:on={spendExp} disabled={!canAfford} onclick={() => (spendExp = true)}>
					Spend {cost} <span class="lu-dim">({exp ?? 0} → {Math.max(0, (exp ?? 0) - cost)})</span>
				</button>
				<button class="lu-btn" class:on={!spendExp} onclick={() => (spendExp = false)}>Keep {exp ?? 0}</button>
			</div>
			{#if !canAfford}
				<p class="lu-warn">You have {exp ?? 0} EXP; reaching level {newLevel} costs {cost}.</p>
			{/if}
		</section>

		{#if statStep}
			<section class="lu-row">
				<h3 class="lu-label">Stat +1</h3>
				<div class="lu-stats">
					{#each STATS as s}
						<button
							class="lu-pill"
							class:on={stat === s}
							disabled={capped(s)}
							onclick={() => (stat = stat === s ? null : s)}
						>
							<span class="lu-pill-label">{s}</span>
							<span class="lu-pill-value">{fmt((stats[s] ?? 0) + (stat === s ? 1 : 0))}</span>
						</button>
					{/each}
				</div>
				<p class="lu-note">
					{#if stat === 'CON'}Max and current HP +3.{:else if stat === 'STR'}Load +1.{:else}(max {fmt(cap)}){/if}
				</p>
			</section>
		{/if}

		<section class="lu-move">
			<h3 class="lu-label">Advanced Move</h3>
			<div class="lu-md">{@html render(move.lines)}</div>
			{#if multi}
				{#if extra}
					<div class="lu-extra">
						<p class="lu-from">From the {extra.className}:</p>
						<div class="lu-md">{@html render(extra.lines)}</div>
					</div>
				{/if}
				{#if choosing}
					<div class="lu-picker">
						<div class="lu-buttons">
							{#each fromClasses as c}
								<button class="lu-btn" class:on={fromClass?.name === c.name} onclick={() => openClass(c)}>{c.name}</button>
							{/each}
						</div>
						{#if fromClass}
							<div class="lu-options">
								{#each options as m}
									<button class="lu-option" onclick={() => chooseMove(m)}>
										<span>{m.name}</span><span class="lu-dim">{m.tier}</span>
									</button>
								{:else}
									<p class="lu-dim">Loading…</p>
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					<button class="lu-btn lu-pick" onclick={() => (choosing = true)}>
						{extra ? 'Choose a different move' : 'Choose a move from another class'}
					</button>
				{/if}
			{/if}
		</section>

		<div class="lu-actions">
			<button class="lu-btn" onclick={oncancel}>Cancel</button>
			<button
				class="lu-btn lu-accept"
				class:off={!legal}
				aria-disabled={!legal}
				title={needsStat && !(multi && !extra) ? 'Take the move without levelling up' : undefined}
				onclick={accept}
			>Accept</button>
		</div>
	</div>
</div>

<style>
	.lu-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.6);
		z-index: 2000;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
		box-sizing: border-box;
	}

	.lu-modal {
		background: #1e1e1e;
		border: 1px solid #444;
		border-radius: 8px;
		padding: 1.25rem 1.5rem;
		width: min(640px, 100%);
		max-height: calc(100vh - 2rem);
		overflow-y: auto;
		overscroll-behavior: contain;
		box-sizing: border-box;
		color: #ddd;
		line-height: 1.5;
		cursor: auto;
	}

	h2 {
		margin: 0 0 1rem;
		font-size: 1.3rem;
		color: #fff;
		text-align: center;
	}

	/* The level being reached: click to type another. */
	.lu-level {
		background: none;
		border: none;
		border-bottom: 1px dashed #666;
		color: inherit;
		font: inherit;
		padding: 0 0.15rem;
		cursor: text;
	}

	.lu-level:hover {
		border-bottom-color: #d4a847;
	}

	.lu-level-input {
		width: 3.2rem;
		background: #252525;
		border: 1px solid #d4a847;
		border-radius: 4px;
		color: #fff;
		font: inherit;
		text-align: center;
	}

	.lu-row {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid #333;
	}

	/* Each section's heading, centred above it. */
	.lu-label {
		margin: 0;
		padding: 0;
		border: none;
		background: none;
		font-size: 1rem;
		font-weight: bold;
		color: #fff;
		text-align: center;
	}

	.lu-buttons {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.4rem;
	}

	.lu-halves {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
		width: 100%;
	}

	.lu-stats {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.4rem;
	}

	/* The stat pills, as in the sheet's header. */
	.lu-pill {
		display: flex;
		align-items: baseline;
		gap: 0.3rem;
		background: #2a2a2a;
		border: 1px solid #3a3a3a;
		border-radius: 999px;
		padding: 0.2rem 0.6rem;
		font: inherit;
		font-size: 0.88rem;
		white-space: nowrap;
		color: #ddd;
		cursor: pointer;
		transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
	}

	.lu-pill:hover:not(:disabled) {
		background: #333;
		border-color: #555;
	}

	.lu-pill.on {
		border-color: #d4a847;
		box-shadow: 0 0 10px #d4a847aa, inset 0 0 6px #d4a84733;
	}

	.lu-pill:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.lu-pill-label {
		font-size: 0.72rem;
		font-weight: bold;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #888;
	}

	.lu-pill-value {
		color: #ddd;
		font-weight: bold;
	}

	.lu-pill.on .lu-pill-value {
		color: #d4a847;
	}

	.lu-btn {
		background: #252525;
		border: 1px solid #444;
		border-radius: 4px;
		color: #ccc;
		cursor: pointer;
		font: inherit;
		font-size: 0.9rem;
		padding: 0.4rem 0.8rem;
		transition: background 0.15s, color 0.15s, border-color 0.15s, box-shadow 0.15s;
	}

	.lu-btn:hover:not(:disabled) {
		background: #333;
		color: #fff;
	}

	.lu-btn.on {
		border-color: #d4a847;
		color: #fff;
		box-shadow: 0 0 10px #d4a847aa, inset 0 0 6px #d4a84733;
	}

	.lu-btn:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}


	.lu-dim {
		color: #888;
		font-size: 0.85em;
	}

	.lu-warn,
	.lu-note {
		margin: 0;
		font-size: 0.85rem;
		text-align: center;
	}

	.lu-warn {
		color: #e0a060;
	}

	.lu-note {
		color: #999;
	}

	.lu-move {
		padding: 0.5rem 0;
	}

	.lu-md :global(h3) {
		font-size: 1.1rem;
		margin: 0.5rem 0;
		padding: 0.3rem 0.6rem;
		border: 1px solid #d4a847;
		border-radius: 4px;
		color: #eee;
	}

	.lu-md :global(p) {
		margin: 0.4rem 0;
	}

	.lu-extra {
		margin: 0.75rem 0 0 1rem;
		padding-left: 0.75rem;
		border-left: 2px solid #444;
	}

	.lu-from {
		margin: 0;
		color: #999;
		font-size: 0.85rem;
	}

	.lu-move > .lu-label {
		margin-bottom: 0.25rem;
	}

	/* Centred, unlike the move's own text. */
	.lu-pick {
		display: block;
		margin: 0.75rem auto 0;
	}

	.lu-picker {
		margin-top: 0.75rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.6rem;
	}

	.lu-picker .lu-options {
		align-self: stretch;
	}

	.lu-options {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		max-height: 40vh;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.lu-option {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		background: #222;
		border: 1px solid #333;
		border-radius: 4px;
		color: #ddd;
		cursor: pointer;
		font: inherit;
		text-align: left;
		padding: 0.4rem 0.7rem;
	}

	.lu-option:hover {
		background: #2e2e2e;
		border-color: #d4a847;
	}

	.lu-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.6rem;
		padding-top: 0.75rem;
		border-top: 1px solid #333;
	}

	.lu-accept:not(.off) {
		background: #d4a847;
		border-color: #d4a847;
		color: #1e1e1e;
		font-weight: bold;
	}

	.lu-accept:not(.off):hover {
		background: #e0b850;
	}

	/* Looks disabled, but still clickable: see accept(). */
	.lu-accept.off {
		opacity: 0.35;
	}

	@media (max-width: 768px) {
		.lu-backdrop {
			align-items: flex-end;
			padding: 0;
		}

		.lu-modal {
			width: 100%;
			max-height: 90vh;
			border-radius: 12px 12px 0 0;
			border-bottom: none;
			padding: 1rem;
		}

		.lu-stats {
			display: grid;
			grid-template-columns: repeat(3, auto);
		}

		.lu-pill {
			justify-content: center;
		}

		.lu-actions .lu-btn {
			flex: 1;
			padding: 0.65rem;
		}
	}
</style>
