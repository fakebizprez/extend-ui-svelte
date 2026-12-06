<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemDateRangeDialog: the "Custom date range" dialog with From/To
	inputs, a two-month range calendar, and quick presets. Applied ranges
	span from the start of the first day to the end of the last. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemDateRangeDialog,
	FileSystemRangeCalendar).
-->
<script lang="ts">
	import FileSystemModal from './FileSystemModal.svelte';
	import {
		DATE_RANGE_DIALOG_PRESETS,
		WEEKDAY_LABELS,
		calendarDayKey,
		calendarMonthCells,
		dateRangePresetRange,
		formatDateInputValue,
		nextCalendarRange,
		parseDateInputValue,
		type DateRange
	} from './filters.js';

	interface Props {
		initialRange?: { from: Date; to: Date };
		onApply: (from: Date, to: Date) => void;
		onClose: () => void;
	}

	let { initialRange, onApply, onClose }: Props = $props();

	const uid = $props.id();
	const today = new Date();
	// The dialog seeds its draft once from the applied range.
	// svelte-ignore state_referenced_locally
	let range = $state<DateRange>(initialRange ? { ...initialRange } : {});
	// Seeded once, edited by the user after.
	// svelte-ignore state_referenced_locally
	let fromInput = $state(formatDateInputValue(initialRange?.from));
	// Seeded once, edited by the user after.
	// svelte-ignore state_referenced_locally
	let toInput = $state(formatDateInputValue(initialRange?.to));
	// The calendar opens on the applied range's month.
	// svelte-ignore state_referenced_locally
	const base = initialRange?.from ?? today;
	let viewMonth = $state(new Date(base.getFullYear(), base.getMonth(), 1));

	const months = $derived([
		viewMonth,
		new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1)
	]);
	const fromKey = $derived(range.from ? calendarDayKey(range.from) : null);
	const toKey = $derived(range.to ? calendarDayKey(range.to) : null);
	const todayKey = calendarDayKey(today);

	function selectRange(next: DateRange): void {
		range = next;
		if (next.from) fromInput = formatDateInputValue(next.from);
		if (next.to) toInput = formatDateInputValue(next.to);
	}

	function shiftMonth(step: number): void {
		viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + step, 1);
	}

	function apply(): void {
		if (!range.from || !range.to) return;
		// Typed dates may come in either order, as the calendar's do.
		const [first, last] = range.from <= range.to ? [range.from, range.to] : [range.to, range.from];
		const from = new Date(first);
		const to = new Date(last);
		from.setHours(0, 0, 0, 0);
		to.setHours(23, 59, 59, 999);
		onApply(from, to);
	}
</script>

<FileSystemModal labelledby={`${uid}-title`} {onClose} class="fs-range-dialog">
	<h2 id={`${uid}-title`} class="fs-range-title">Custom date range</h2>
	<div class="fs-range-panel">
		<div class="fs-range-fields">
			<label class="fs-range-field">
				<span>From</span>
				<input
					type="text"
					placeholder="YYYY-MM-DD"
					aria-label="From date"
					value={fromInput}
					oninput={(event) => {
						fromInput = event.currentTarget.value;
						const parsed = parseDateInputValue(fromInput);
						if (parsed) range = { ...range, from: parsed };
					}}
				/>
			</label>
			<label class="fs-range-field">
				<span>To</span>
				<input
					type="text"
					placeholder="YYYY-MM-DD"
					aria-label="To date"
					value={toInput}
					oninput={(event) => {
						toInput = event.currentTarget.value;
						const parsed = parseDateInputValue(toInput);
						if (parsed) range = { ...range, to: parsed };
					}}
				/>
			</label>
		</div>
		<div class="fs-calendar">
			<button
				type="button"
				aria-label="Previous month"
				class="fs-calendar-nav fs-calendar-prev"
				onclick={() => shiftMonth(-1)}
			>
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
					<path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<button
				type="button"
				aria-label="Next month"
				class="fs-calendar-nav fs-calendar-next"
				onclick={() => shiftMonth(1)}
			>
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
					<path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<div class="fs-calendar-months">
				{#each months as month, monthIndex (`${month.getFullYear()}-${month.getMonth()}`)}
					{@const monthLabel = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
					<div class="fs-calendar-month" class:second={monthIndex === 1}>
						<div class="fs-calendar-caption">{monthLabel}</div>
						<div class="fs-calendar-weekdays" aria-hidden="true">
							{#each WEEKDAY_LABELS as weekday (weekday)}
								<span>{weekday}</span>
							{/each}
						</div>
						<div class="fs-calendar-days" role="group" aria-label={monthLabel}>
							{#each calendarMonthCells(month) as day, cellIndex (cellIndex)}
								{#if day}
									{@const dayKey = calendarDayKey(day)}
									{@const isFrom = dayKey === fromKey}
									{@const isTo = dayKey === toKey}
									{@const inRange = fromKey !== null && toKey !== null && dayKey > fromKey && dayKey < toKey}
									<button
										type="button"
										class="fs-calendar-day"
										class:in-range={inRange}
										class:endpoint={isFrom || isTo}
										class:range-start={isFrom && toKey !== null && fromKey !== toKey}
										class:range-end={isTo && fromKey !== toKey}
										class:today={dayKey === todayKey && !isFrom && !isTo}
										aria-label={day.toLocaleDateString('en-US', {
											weekday: 'long',
											month: 'long',
											day: 'numeric',
											year: 'numeric'
										})}
										aria-pressed={isFrom || isTo || inRange}
										onclick={() => selectRange(nextCalendarRange(range, day))}
									>
										{day.getDate()}
									</button>
								{:else}
									<span></span>
								{/if}
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</div>
		<div class="fs-range-presets">
			{#each DATE_RANGE_DIALOG_PRESETS as preset (preset)}
				<button
					type="button"
					class="fs-range-button"
					onclick={() => selectRange(dateRangePresetRange(preset, new Date()))}
				>
					{preset}
				</button>
			{/each}
		</div>
	</div>
	<div class="fs-range-footer">
		<button type="button" class="fs-range-button" onclick={onClose}>Cancel</button>
		<button
			type="button"
			class="fs-range-button fs-range-apply"
			disabled={!range.from || !range.to}
			onclick={apply}
		>
			Apply
		</button>
	</div>
</FileSystemModal>

<style>
	:global(.fs-modal.fs-range-dialog) {
		width: 30rem;
		padding: 1.5rem;
		gap: 1rem;
		overflow-y: auto;
	}

	.fs-range-title {
		margin: 0;
		font-size: 1.125rem;
		font-weight: 600;
	}

	.fs-range-panel {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.fs-range-fields {
		display: flex;
		gap: 0.75rem;
	}

	.fs-range-field {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.375rem;
		font-size: 0.75rem;
		font-weight: 500;
	}

	.fs-range-field input {
		height: 2rem;
		padding: 0 0.625rem;
		border: 1px solid var(--fs-input);
		border-radius: 0.5rem;
		background: var(--fs-bg);
		color: var(--fs-fg);
		font: inherit;
		font-size: 0.875rem;
		font-weight: 400;
		outline: none;
	}

	.fs-range-field input:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-calendar {
		position: relative;
	}

	.fs-calendar-nav {
		position: absolute;
		top: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.5rem;
		height: 1.5rem;
		padding: 0;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: var(--fs-muted);
		cursor: pointer;
	}

	.fs-calendar-nav:hover {
		background: var(--fs-accent);
		color: var(--fs-fg);
	}

	.fs-calendar-prev {
		left: 0;
	}

	.fs-calendar-next {
		right: 0;
	}

	.fs-calendar-months {
		display: grid;
		grid-template-columns: 1fr;
		gap: 1rem;
	}

	@media (min-width: 640px) {
		.fs-calendar-months {
			grid-template-columns: 1fr 1fr;
		}
	}

	@media (max-width: 639px) {
		.fs-calendar-month.second {
			display: none;
		}
	}

	.fs-calendar-caption {
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.5rem;
		text-align: center;
	}

	.fs-calendar-weekdays,
	.fs-calendar-days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		text-align: center;
	}

	.fs-calendar-weekdays {
		margin-top: 0.25rem;
		font-size: 0.75rem;
		line-height: 1.5rem;
		color: var(--fs-muted);
	}

	.fs-calendar-days {
		row-gap: 1px;
	}

	.fs-calendar-day {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 1.75rem;
		padding: 0;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
		cursor: pointer;
		outline: none;
	}

	.fs-calendar-day:hover {
		background: var(--fs-accent);
	}

	.fs-calendar-day:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-calendar-day.in-range {
		border-radius: 0;
		background: var(--fs-accent);
	}

	.fs-calendar-day.endpoint {
		background: var(--fs-primary);
		color: var(--fs-primary-fg);
	}

	.fs-calendar-day.range-start {
		border-top-right-radius: 0;
		border-bottom-right-radius: 0;
	}

	.fs-calendar-day.range-end {
		border-top-left-radius: 0;
		border-bottom-left-radius: 0;
	}

	.fs-calendar-day.today {
		font-weight: 600;
		color: var(--fs-primary);
	}

	.fs-range-presets {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
	}

	.fs-range-button {
		height: 2rem;
		padding: 0 0.75rem;
		border: 1px solid var(--fs-input);
		border-radius: 0.5rem;
		background: var(--fs-bg);
		color: var(--fs-fg);
		font: inherit;
		font-size: 0.875rem;
		cursor: pointer;
		outline: none;
	}

	.fs-range-button:hover {
		background: var(--fs-accent);
	}

	.fs-range-button:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-range-button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.fs-range-footer {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.fs-range-apply {
		border-color: var(--fs-primary);
		background: var(--fs-primary);
		color: var(--fs-primary-fg);
	}

	.fs-range-apply:hover {
		background: var(--fs-primary);
		opacity: 0.9;
	}
</style>
