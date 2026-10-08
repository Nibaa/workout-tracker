<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import {
		getExerciseSlots, getExerciseLogs, getExercise, getExercises, getSetLogs,
		finishWorkoutSession, createExerciseLog, getAlternatingExerciseId,
		createSetLog, getSettings, getAllExerciseIdsForSlot, getLastPerformance, getLastPerformanceForSlot,
		pauseWorkoutSession,
		resumeWorkoutSession,
		updateExerciseSlot, deleteWorkoutSession, planExerciseTargets, type PlannedExerciseSet,
		isMyoRepSlot, getExerciseLogProgressionMode,
		updateSplitDay
	} from '$lib/store';
	import { db } from '$lib/db';
	import type { WorkoutSession, SplitDay, ExerciseSlot, ExerciseLog, SetLog, Exercise, Settings, ExercisePerformanceSnapshot, ExerciseProgressionMode } from '$lib/types';

	type SessionExerciseLog = ExerciseLog & { sets: SetLog[]; exercise?: Exercise };
	type PreviousPerformance = ExercisePerformanceSnapshot;
	type SessionExerciseStructureDraft = {
		progressionMode: ExerciseProgressionMode;
		targetSets: number;
		targetReps: number;
		targetWeight: number;
		myoActivationTargetReps: number;
		myoMiniSetTargetReps: number;
		myoMiniSetCount: number;
	};

	let session = $state<WorkoutSession | undefined>();
	let splitDay = $state<SplitDay | undefined>();
	let slots = $state<Array<ExerciseSlot & {
		exercise?: Exercise;
		alternateExercises?: Exercise[];
		suggestedExerciseId?: string;
		previewTargetsByExerciseId?: Record<string, PlannedExerciseSet[]>;
		previousPerformanceByExerciseId?: Record<string, PreviousPerformance | null>;
		logs?: SessionExerciseLog[];
		activeLog?: SessionExerciseLog;
		completedLogs?: SessionExerciseLog[];
		availableExerciseIds?: string[];
		done?: boolean;
		started?: boolean;
	}>>([]);
	let extraLogs = $state<SessionExerciseLog[]>([]);
	let allExercises = $state<Exercise[]>([]);
	let loading = $state(true);
	let elapsed = $state('00:00');
	let timer: ReturnType<typeof setInterval>;
	let settings = $state<Settings>(getSettings());
	let showAddExercise = $state(false);
	let extraExerciseId = $state('');
	let extraExerciseDraft = $state<SessionExerciseStructureDraft>(createDefaultExerciseStructureDraft());
	let showSubstituteBySlotId = $state<Record<string, boolean>>({});
	let substituteExerciseIdsBySlotId = $state<Record<string, string>>({});
	let substituteDraftsBySlotId = $state<Record<string, SessionExerciseStructureDraft>>({});

	const sessionId = $derived($page.params.id ?? '');

	onMount(async () => {
		settings = getSettings();
		await loadSession();
		timer = setInterval(updateElapsed, 1000);
	});

	onDestroy(() => {
		clearInterval(timer);
	});

	function createDefaultExerciseStructureDraft(): SessionExerciseStructureDraft {
		return {
			progressionMode: 'standard',
			targetSets: 3,
			targetReps: Math.max(1, settings.defaultRepTarget - 4),
			targetWeight: 0,
			myoActivationTargetReps: settings.defaultRepTarget,
			myoMiniSetTargetReps: 4,
			myoMiniSetCount: 4
		};
	}

	function createExerciseStructureDraftFromSlot(slot: typeof slots[number]): SessionExerciseStructureDraft {
		const preview = slot.previewTargetsByExerciseId?.[slot.suggestedExerciseId ?? slot.exerciseId];
		const firstSet = preview?.[0];
		return {
			progressionMode: slot.progressionMode ?? 'standard',
			targetSets: slot.targetSets,
			targetReps: firstSet?.targetReps ?? slot.targetReps ?? Math.max(1, settings.defaultRepTarget - 4),
			targetWeight: firstSet?.targetWeight ?? 0,
			myoActivationTargetReps: slot.myoActivationTargetReps ?? firstSet?.targetReps ?? settings.defaultRepTarget,
			myoMiniSetTargetReps: slot.myoMiniSetTargetReps ?? preview?.[1]?.targetReps ?? 4,
			myoMiniSetCount: slot.myoMiniSetCount ?? Math.max(1, slot.targetSets - 1)
		};
	}

	function applyPreviousPerformanceToDraft(
		draft: SessionExerciseStructureDraft,
		performance: PreviousPerformance | null,
		isBodyweight: boolean
	) {
		if (!performance || performance.sets.length === 0) {
			if (isBodyweight) {
				draft.targetWeight = 0;
			}
			return;
		}

		const [firstSet, secondSet] = performance.sets;
		const weight = isBodyweight ? 0 : (firstSet.actualWeight ?? firstSet.targetWeight);

		if (performance.progressionMode === 'myoreps') {
			draft.progressionMode = 'myoreps';
			draft.targetWeight = weight;
			draft.myoActivationTargetReps = firstSet.targetReps;
			draft.myoMiniSetTargetReps = secondSet?.targetReps ?? 4;
			draft.myoMiniSetCount = Math.max(1, performance.sets.length - 1);
			return;
		}

		draft.progressionMode = 'standard';
		draft.targetSets = Math.max(1, performance.sets.length);
		draft.targetReps = firstSet.targetReps;
		draft.targetWeight = weight;
	}

	function buildPlannedSetsFromDraft(
		draft: SessionExerciseStructureDraft,
		isBodyweight: boolean
	): PlannedExerciseSet[] {
		const targetWeight = isBodyweight ? 0 : draft.targetWeight;

		if (draft.progressionMode === 'myoreps') {
			return [
				{
					setNumber: 1,
					targetWeight,
					targetReps: draft.myoActivationTargetReps
				},
				...Array.from({ length: draft.myoMiniSetCount }, (_, index) => ({
					setNumber: index + 2,
					targetWeight,
					targetReps: draft.myoMiniSetTargetReps
				}))
			];
		}

		return Array.from({ length: draft.targetSets }, (_, index) => ({
			setNumber: index + 1,
			targetWeight,
			targetReps: draft.targetReps
		}));
	}

	function getExerciseLogStructureFields(draft: SessionExerciseStructureDraft): Pick<ExerciseLog, 'progressionMode' | 'targetSets' | 'myoActivationTargetReps' | 'myoMiniSetTargetReps' | 'myoMiniSetCount'> {
		if (draft.progressionMode === 'myoreps') {
			return {
				progressionMode: 'myoreps',
				targetSets: draft.myoMiniSetCount + 1,
				myoActivationTargetReps: draft.myoActivationTargetReps,
				myoMiniSetTargetReps: draft.myoMiniSetTargetReps,
				myoMiniSetCount: draft.myoMiniSetCount
			};
		}

		return {
			progressionMode: 'standard',
			targetSets: draft.targetSets,
			myoActivationTargetReps: undefined,
			myoMiniSetTargetReps: undefined,
			myoMiniSetCount: undefined
		};
	}

	function getSelectedSubstituteExercise(slotId: string): Exercise | undefined {
		const selectedExerciseId = substituteExerciseIdsBySlotId[slotId];
		return allExercises.find(exercise => exercise.id === selectedExerciseId);
	}

	async function createConfiguredExerciseLog(
		exercise: Exercise,
		draft: SessionExerciseStructureDraft,
		slotId?: string
	): Promise<ExerciseLog | undefined> {
		if (!session) return undefined;

		const log = await createExerciseLog({
			sessionId: session.id,
			exerciseId: exercise.id,
			slotId,
			order: getNextLogOrder(),
			...getExerciseLogStructureFields(draft)
		});

		const plannedSets = buildPlannedSetsFromDraft(draft, exercise.isBodyweight);
		for (const plannedSet of plannedSets) {
			await createSetLog({
				exerciseLogId: log.id,
				setNumber: plannedSet.setNumber,
				targetWeight: plannedSet.targetWeight,
				targetReps: plannedSet.targetReps,
				isWarmup: false,
				completed: false
			});
		}

		return log;
	}

	function updateElapsed() {
		if (!session) return;
		const diff = Date.now() - new Date(session.startedAt).getTime();
		const mins = Math.floor(diff / 60000);
		const secs = Math.floor((diff % 60000) / 1000);
		elapsed = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
	}

	async function loadSession() {
		loading = true;
		if (!sessionId) { goto('/'); return; }
		session = await db.workoutSessions.get(sessionId);
		if (!session) { goto('/'); return; }
		allExercises = await getExercises();

		const currentSplitDay = await db.splitDays.get(session.splitDayId);
		if (!currentSplitDay) { goto('/'); return; }
		splitDay = currentSplitDay;

		const rawSlots = await getExerciseSlots(currentSplitDay.id);
		const existingLogs = await getExerciseLogs(session.id);
		extraLogs = await Promise.all(existingLogs
			.filter(log => !log.slotId)
			.map(async (log) => ({
				...log,
				exercise: log.exerciseId ? await getExercise(log.exerciseId) : undefined,
				sets: await getSetLogs(log.id)
			})));

		slots = await Promise.all(rawSlots.map(async (slot) => {
			const exercise = await getExercise(slot.exerciseId);
			const allExerciseIds = getAllExerciseIdsForSlot(slot);
			const altIds = getAllExerciseIdsForSlot(slot).slice(1);
			const alternateExercises = (await Promise.all(altIds.map(id => getExercise(id)))).filter((e): e is Exercise => !!e);
			let suggestedExerciseId = slot.exerciseId;

			if (slot.type === 'alternating' && altIds.length > 0) {
				suggestedExerciseId = await getAlternatingExerciseId(slot, currentSplitDay.id);
			}

			const logs = await Promise.all(existingLogs
				.filter(log => log.slotId === slot.id)
				.map(async (log) => ({
					...log,
					exercise: log.exerciseId ? await getExercise(log.exerciseId) : undefined,
					sets: await getSetLogs(log.id)
				})));
			const activeLog = logs.find(log => log.finishedAt == null);
			const completedLogs = logs.filter(log => log.finishedAt != null);
			const availableExerciseIds = allExerciseIds.filter(exerciseId => !logs.some(log => log.exerciseId === exerciseId));
			const previewTargetsByExerciseId = !activeLog
				? Object.fromEntries(await Promise.all(
					allExerciseIds.map(async (exerciseId) => ([
						exerciseId,
						await planExerciseTargets(slot, exerciseId, currentSplitDay.id, currentSplitDay.defaultRepTarget, settings)
					] as const))
				))
				: undefined;
			const previousPerformanceByExerciseId = !activeLog
				? Object.fromEntries(await Promise.all(
					allExerciseIds.map(async (exerciseId) => ([
						exerciseId,
						await getLastPerformanceForSlot(slot, exerciseId, currentSplitDay.id)
					] as const))
				))
				: undefined;

			return {
				...slot,
				exercise,
				alternateExercises,
				suggestedExerciseId,
				previewTargetsByExerciseId,
				previousPerformanceByExerciseId,
				logs,
				activeLog,
				completedLogs,
				availableExerciseIds,
				done: completedLogs.length > 0,
				started: logs.length > 0
			};
		}));

		loading = false;
	}

	function getNextLogOrder(): number {
		return slots.reduce((count, currentSlot) => count + (currentSlot.logs?.length ?? 0), 0) + extraLogs.length;
	}

	async function startExercise(slot: typeof slots[0], exerciseId?: string) {
		if (!session) return;
		const eid = exerciseId ?? slot.suggestedExerciseId ?? slot.exerciseId;
		const nextOrder = getNextLogOrder();

		const log = await createExerciseLog({
			sessionId: session.id,
			exerciseId: eid,
			slotId: slot.id,
			order: nextOrder
		});

		const plannedSets = await planExerciseTargets(
			slot,
			eid,
			session.splitDayId,
			splitDay?.defaultRepTarget,
			settings
		);

		for (const plannedSet of plannedSets) {
			await createSetLog({
				exerciseLogId: log.id,
				setNumber: plannedSet.setNumber,
				targetWeight: plannedSet.targetWeight,
				targetReps: plannedSet.targetReps,
				isWarmup: false,
				completed: false
			});
		}

		if (slot.deloadWeight !== undefined) {
			await updateExerciseSlot(slot.id, { deloadWeight: undefined, deloadReps: undefined });
		}

		goto(`/workout/${session.id}/exercise/${log.id}`);
	}

	async function handleFinishWorkout() {
		if (!session) return;
		await finishWorkoutSession(session.id);
		goto(`/workout/${session.id}/complete`);
	}

	async function handlePauseWorkout() {
		if (!session) return;
		await pauseWorkoutSession(session.id);
		goto('/');
	}

	async function handleResumeWorkout() {
		if (!session) return;
		await resumeWorkoutSession(session.id);
		session = { ...session, status: 'in-progress', pausedAt: undefined };
	}

	function formatPausedSince(timestamp: string | undefined): string {
		if (!timestamp) return 'earlier';
		return new Date(timestamp).toLocaleString();
	}

	async function handleAbandonWorkout() {
		if (!session) return;
		await deleteWorkoutSession(session.id);
		goto('/');
	}

	async function handleSkipExercise(slot: typeof slots[0]) {
		if (!session) return;
		// Create a log entry marked as finished immediately (skipped — 0 sets completed)
		const nextOrder = getNextLogOrder();
		const eid = slot.availableExerciseIds?.includes(slot.suggestedExerciseId ?? '')
			? slot.suggestedExerciseId
			: slot.availableExerciseIds?.[0] ?? slot.exerciseId;
		const log = await createExerciseLog({
			sessionId: session.id,
			exerciseId: eid,
			slotId: slot.id,
			order: nextOrder
		});
		// Mark as finished right away (no sets)
		await db.exerciseLogs.update(log.id, { finishedAt: new Date().toISOString() });
		await loadSession();
	}

	async function handleExtraExerciseSelection(exerciseId: string) {
		extraExerciseId = exerciseId;

		if (!session || !exerciseId) {
			return;
		}

		const exercise = allExercises.find(candidate => candidate.id === exerciseId);
		if (!exercise) {
			return;
		}

		const lastPerformance = await getLastPerformance(exerciseId, session.splitDayId);
		applyPreviousPerformanceToDraft(extraExerciseDraft, lastPerformance, exercise.isBodyweight);
	}

	function resetAddExerciseForm() {
		showAddExercise = false;
		extraExerciseId = '';
		extraExerciseDraft = createDefaultExerciseStructureDraft();
	}

	async function handleAddExercise() {
		if (!session || !extraExerciseId) return;

		const selectedExercise = allExercises.find(exercise => exercise.id === extraExerciseId);
		if (!selectedExercise) return;

		const log = await createConfiguredExerciseLog(selectedExercise, extraExerciseDraft);
		if (!log) return;

		resetAddExerciseForm();

		goto(`/workout/${session.id}/exercise/${log.id}`);
	}

	function getSubstituteExerciseOptions(slot: typeof slots[0]): Exercise[] {
		const slotExerciseIds = new Set(getAllExerciseIdsForSlot(slot));
		const usedExerciseIds = new Set(
			(slot.logs ?? [])
				.map(log => log.exerciseId)
				.filter((exerciseId): exerciseId is string => !!exerciseId)
		);

		return allExercises.filter(exercise => !slotExerciseIds.has(exercise.id) && !usedExerciseIds.has(exercise.id));
	}

	function openSubstitutePicker(slot: typeof slots[0]) {
		const [firstOption] = getSubstituteExerciseOptions(slot);
		if (!firstOption) return;

		substituteExerciseIdsBySlotId = {
			...substituteExerciseIdsBySlotId,
			[slot.id]: substituteExerciseIdsBySlotId[slot.id] ?? firstOption.id
		};
		substituteDraftsBySlotId = {
			...substituteDraftsBySlotId,
			[slot.id]: substituteDraftsBySlotId[slot.id] ?? createExerciseStructureDraftFromSlot(slot)
		};
		showSubstituteBySlotId = {
			...showSubstituteBySlotId,
			[slot.id]: true
		};
	}

	function closeSubstitutePicker(slotId: string) {
		showSubstituteBySlotId = {
			...showSubstituteBySlotId,
			[slotId]: false
		};
	}

	async function handleStartSubstitute(slot: typeof slots[0]) {
		const selectedExerciseId = substituteExerciseIdsBySlotId[slot.id] ?? getSubstituteExerciseOptions(slot)[0]?.id;
		if (!selectedExerciseId) return;
		const selectedExercise = allExercises.find(exercise => exercise.id === selectedExerciseId);
		if (!selectedExercise) return;
		const draft = substituteDraftsBySlotId[slot.id] ?? createExerciseStructureDraftFromSlot(slot);

		closeSubstitutePicker(slot.id);
		const log = await createConfiguredExerciseLog(selectedExercise, draft, slot.id);
		if (!log) return;

		if (slot.deloadWeight !== undefined) {
			await updateExerciseSlot(slot.id, { deloadWeight: undefined, deloadReps: undefined });
		}

		goto(`/workout/${session!.id}/exercise/${log.id}`);
	}

	async function saveReminderNote() {
		if (!splitDay) return;
		const trimmed = reminderNoteValue.trim();
		await updateSplitDay(splitDay.id, { reminderNote: trimmed || undefined });
		splitDay = { ...splitDay, reminderNote: trimmed || undefined };
		editingReminderNote = false;
	}

	let showAbandonConfirm = $state(false);
	let dismissedReminderNote = $state(false);
	let editingReminderNote = $state(false);
	let reminderNoteValue = $state('');

	function getSlotStatusColor(slot: typeof slots[0]): string {
		if (slot.activeLog) return 'border-warning';
		if (slot.done) return 'border-success';
		return 'border-dark-border';
	}

	function getSlotStructureLabel(slot: typeof slots[0]): string {
		if (isMyoRepSlot(slot)) {
			const miniSetCount = slot.myoMiniSetCount ?? Math.max(1, slot.targetSets - 1);
			return `1 activation + ${miniSetCount} mini-sets`;
		}

		return `${slot.targetSets} sets`;
	}

	function getSupersetLabel(slot: typeof slots[0]): string | null {
		if (!slot.supersetGroup) return null;
		const groupKeys = [...new Set(slots.map(candidate => candidate.supersetGroup).filter((group): group is string => !!group))];
		const index = groupKeys.indexOf(slot.supersetGroup);
		return `Superset ${index >= 0 ? index + 1 : groupKeys.length + 1}`;
	}

	function getSupersetPartnerNames(slot: typeof slots[0]): string[] {
		if (!slot.supersetGroup) return [];
		return slots
			.filter(candidate => candidate.id !== slot.id && candidate.supersetGroup === slot.supersetGroup)
			.map(candidate => candidate.exercise?.name ?? 'Unknown');
	}

	function formatCompletedLogSummary(slot: typeof slots[0] | null, log: SessionExerciseLog, includeExerciseName: boolean): string {
		const completedSets = log.sets.filter(set => set.completed);
		const label = log.exercise?.name ?? log.customExerciseName ?? 'Custom exercise';
		const prefix = includeExerciseName ? `${label}: ` : '';

		if (completedSets.length === 0) {
			return `${prefix}Skipped`;
		}

		if (getExerciseLogProgressionMode(log, slot ?? undefined) === 'myoreps') {
			const [activationSet, ...miniSets] = completedSets;
			const weight = activationSet ? (activationSet.actualWeight ?? activationSet.targetWeight) : 0;
			const weightPrefix = weight > 0 ? `${weight}kg · ` : '';
			const activationReps = activationSet?.actualReps ?? activationSet?.targetReps ?? 0;
			const miniSummary = miniSets.map(set => set.actualReps ?? set.targetReps).join(', ');
			return `${prefix}${weightPrefix}${activationReps}${miniSummary ? ` + ${miniSummary}` : ''}`;
		}

		return `${prefix}${completedSets
			.map(set => `Set ${set.setNumber}: ${set.actualWeight ?? set.targetWeight}kg × ${set.actualReps ?? set.targetReps} reps`)
			.join(' · ')}`;
	}

	function getLogDisplayName(log: SessionExerciseLog): string {
		return log.exercise?.name ?? log.customExerciseName ?? 'Custom exercise';
	}

	function shouldIncludeExerciseName(slot: typeof slots[0], log: SessionExerciseLog): boolean {
		if (slot.type === 'alternating' || log.customExerciseName) {
			return true;
		}

		if (!log.exerciseId) {
			return false;
		}

		return !getAllExerciseIdsForSlot(slot).includes(log.exerciseId);
	}

	function getSelectedExtraExercise(): Exercise | undefined {
		return allExercises.find(exercise => exercise.id === extraExerciseId);
	}

	function formatPlannedSetValue(plannedSet: PlannedExerciseSet): string {
		return plannedSet.targetWeight > 0
			? `${plannedSet.targetWeight}kg x ${plannedSet.targetReps}`
			: `${plannedSet.targetReps} reps`;
	}

	function formatPlannedSetSummary(slot: typeof slots[0], plannedSets: PlannedExerciseSet[]): string {
		if (plannedSets.length === 0) return 'No target';

		if (isMyoRepSlot(slot)) {
			const [activationSet, ...miniSets] = plannedSets;
			if (!activationSet) return 'No target';
			const weightPrefix = activationSet.targetWeight > 0 ? `${activationSet.targetWeight}kg · ` : '';
			if (miniSets.length === 0) {
				return `${weightPrefix}${activationSet.targetReps}`;
			}

			const firstMiniTarget = miniSets[0]?.targetReps ?? 0;
			const uniformMiniTargets = miniSets.every(set => set.targetReps === firstMiniTarget);
			return `${weightPrefix}${activationSet.targetReps} + ${uniformMiniTargets ? `${firstMiniTarget}×${miniSets.length}` : miniSets.map(set => set.targetReps).join(', ')}`;
		}

		const [firstSet] = plannedSets;
		const uniform = plannedSets.every(set =>
			set.targetWeight === firstSet.targetWeight && set.targetReps === firstSet.targetReps
		);

		if (uniform) {
			const summary = formatPlannedSetValue(firstSet);
			return plannedSets.length > 1 ? `${summary} for ${plannedSets.length} sets` : summary;
		}

		return plannedSets.map(set => `S${set.setNumber} ${formatPlannedSetValue(set)}`).join(' · ');
	}

	function formatLastPerformanceSummary(
		slot: typeof slots[0],
		exercise: Exercise | undefined,
		performance: PreviousPerformance | null | undefined
	): string | null {
		if (!performance || performance.sets.length === 0) return null;

		const [firstSet, ...remainingSets] = performance.sets;
		const firstWeight = firstSet.actualWeight ?? firstSet.targetWeight;
		const weightPrefix = !exercise?.isBodyweight && firstWeight > 0 ? `${firstWeight}kg x ` : '';

		if (performance.progressionMode === 'myoreps') {
			const activationReps = firstSet.actualReps ?? firstSet.targetReps;
			const miniSetReps = remainingSets
				.map(set => set.actualReps ?? set.targetReps)
				.slice(0, 3);
			const extraMiniSets = Math.max(0, remainingSets.length - miniSetReps.length);
			return `${weightPrefix}${activationReps}${miniSetReps.length > 0 ? ` + ${miniSetReps.join(', ')}${extraMiniSets > 0 ? ', ...' : ''}` : ''}`;
		}

		const repSummary = performance.sets
			.map(set => set.actualReps ?? set.targetReps)
			.slice(0, 4);
		const extraSets = Math.max(0, performance.sets.length - repSummary.length);
		return `${weightPrefix}${repSummary.join(', ')}${extraSets > 0 ? ', ...' : ''}`;
	}
</script>

<div class="max-w-lg mx-auto px-4 pt-4">
	{#if loading}
		<div class="text-text-secondary text-center py-12">Loading...</div>
	{:else if session && splitDay}
		{#if session.status === 'paused'}
			<div class="mb-4 rounded-xl border border-warning/50 bg-warning/10 p-4">
				<div class="flex items-start justify-between gap-3">
					<div>
						<p class="text-sm font-semibold text-warning">Workout paused</p>
						<p class="text-xs text-text-secondary mt-1">Paused since {formatPausedSince(session.pausedAt)}</p>
					</div>
					<button
						onclick={handleResumeWorkout}
						class="rounded-lg bg-warning px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-yellow-600"
					>
						Resume now
					</button>
				</div>
			</div>
		{/if}
		<div class="flex items-center justify-between mb-5">
			<div>
				<h1 class="text-xl font-bold">{splitDay.name}</h1>
				<span class="text-text-muted text-sm">Duration: {elapsed}</span>
			</div>
			<div class="flex gap-2">
				<button
					onclick={handlePauseWorkout}
					class="text-warning hover:text-yellow-400 text-sm px-2 py-2 transition-colors"
				>
					Pause
				</button>
				<button
					onclick={() => showAbandonConfirm = true}
					class="text-text-muted hover:text-danger text-sm px-2 py-2 transition-colors"
				>
					Abandon
				</button>
				<button
					onclick={handleFinishWorkout}
					class="bg-danger hover:bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
				>
					Finish
				</button>
			</div>
		</div>

		{#if editingReminderNote}
			<div class="bg-dark-card rounded-xl p-4 mb-4 space-y-2">
				<p class="text-xs font-semibold text-warning">Reminder for {splitDay.name}</p>
				<textarea bind:value={reminderNoteValue} placeholder="Reminder shown next time this day comes up..." rows="2"
					class="w-full bg-dark-surface text-text-primary px-3 py-2 rounded-lg border border-dark-border focus:border-accent focus:outline-none resize-none text-sm"
				></textarea>
				<div class="flex gap-2">
					<button onclick={saveReminderNote} class="flex-1 bg-accent hover:bg-accent-hover text-white py-1.5 rounded text-sm font-medium">Save</button>
					<button onclick={() => editingReminderNote = false} class="px-4 bg-dark-surface text-text-secondary py-1.5 rounded text-sm">Cancel</button>
				</div>
			</div>
		{:else if splitDay.reminderNote && !dismissedReminderNote}
			<div class="bg-warning/10 border border-warning/50 rounded-xl p-4 mb-4">
				<div class="flex items-start justify-between gap-3">
					<div class="flex-1">
						<p class="text-xs font-semibold text-warning mb-1">Reminder for {splitDay.name}</p>
						<p class="text-sm text-text-primary">{splitDay.reminderNote}</p>
					</div>
					<div class="flex gap-2 items-center shrink-0">
						<button onclick={() => { reminderNoteValue = splitDay!.reminderNote ?? ''; editingReminderNote = true; }} class="text-warning text-xs">Edit</button>
						<button onclick={() => dismissedReminderNote = true} class="text-warning text-lg leading-none">×</button>
					</div>
				</div>
			</div>
		{:else}
			<button onclick={() => { reminderNoteValue = splitDay!.reminderNote ?? ''; editingReminderNote = true; }}
				class="text-text-muted hover:text-accent text-xs mb-3 block"
			>
				+ Set reminder for next {splitDay.name}
			</button>
		{/if}

		{#if showAbandonConfirm}
			<div class="bg-danger/10 rounded-xl p-4 border border-danger mb-4">
				<p class="text-sm text-danger font-medium mb-3">Abandon this workout? All logged data will be deleted.</p>
				<div class="flex gap-2">
					<button
						onclick={handleAbandonWorkout}
						class="flex-1 bg-danger text-white py-2 rounded-lg text-sm font-medium"
					>
						Abandon
					</button>
					<button
						onclick={() => showAbandonConfirm = false}
						class="flex-1 bg-dark-surface text-text-secondary py-2 rounded-lg text-sm font-medium"
					>
						Cancel
					</button>
				</div>
			</div>
		{/if}

		<div class="space-y-3">
			{#each slots as slot}
				{@const substituteOptions = getSubstituteExerciseOptions(slot)}
				<div class="bg-dark-card rounded-xl p-4 border-l-4 {getSlotStatusColor(slot)}">
					<div class="flex items-center justify-between mb-2">
						<div>
							<span class="font-medium">{slot.exercise?.name ?? 'Unknown'}</span>
							{#if slot.type === 'optional'}
								<span class="text-text-muted text-xs ml-1">(optional)</span>
							{/if}
						</div>
						{#if slot.activeLog}
							<span class="text-warning text-sm">In progress</span>
						{:else if slot.done}
							<span class="text-success text-sm">✓ Done</span>
						{/if}
					</div>

					<div class="text-text-secondary text-xs mb-3">
						{getSlotStructureLabel(slot)}
						{#if slot.type === 'alternating' && slot.alternateExercises && slot.alternateExercises.length > 0}
							· alternates with {slot.alternateExercises.map(e => e.name).join(', ')}
						{/if}
						{#if slot.supersetGroup}
							· {getSupersetLabel(slot)}
						{/if}
					</div>
					{#if slot.supersetGroup}
						{@const supersetPartners = getSupersetPartnerNames(slot)}
						{#if supersetPartners.length > 0}
							<div class="text-text-muted text-xs mb-3">Pair with {supersetPartners.join(' + ')}</div>
						{/if}
					{/if}

					{#if slot.completedLogs && slot.completedLogs.length > 0}
						<div class="space-y-1 mb-3">
							{#each slot.completedLogs as completedLog}
								<div class="flex items-start gap-2">
									<div class="flex-1 text-xs {completedLog.sets.filter(set => set.completed).length === 0 ? 'text-text-muted italic' : 'text-text-secondary'}">
										{formatCompletedLogSummary(slot, completedLog, shouldIncludeExerciseName(slot, completedLog))}
									</div>
									<button
										onclick={() => goto(`/workout/${session!.id}/exercise/${completedLog.id}`)}
										class="text-accent text-xs"
									>
										Edit
									</button>
								</div>
							{/each}
						</div>
					{/if}

					{#if slot.activeLog}
						<!-- Resume -->
						<button
							onclick={() => goto(`/workout/${session!.id}/exercise/${slot.activeLog!.id}`)}
							class="w-full bg-warning/20 text-warning py-2 rounded-lg text-sm font-medium"
						>
							Resume
						</button>
					{:else if slot.availableExerciseIds && slot.availableExerciseIds.length > 0}
						<!-- Start exercise -->
						{#if slot.previewTargetsByExerciseId}
							<div class="space-y-1 mb-3">
								{#if slot.type === 'alternating' && slot.alternateExercises && slot.alternateExercises.length > 0}
									{#if slot.exercise && slot.availableExerciseIds.includes(slot.exerciseId) && slot.previewTargetsByExerciseId[slot.exerciseId]}
										<div class="space-y-0.5">
											<div class="text-xs {slot.suggestedExerciseId === slot.exerciseId ? 'text-accent' : 'text-text-muted'}">
												{slot.exercise.name}: {formatPlannedSetSummary(slot, slot.previewTargetsByExerciseId[slot.exerciseId])}
											</div>
											{#if slot.previousPerformanceByExerciseId?.[slot.exerciseId]}
												<p class="text-[11px] text-text-muted">Last: {formatLastPerformanceSummary(slot, slot.exercise, slot.previousPerformanceByExerciseId[slot.exerciseId])}</p>
											{/if}
										</div>
									{/if}
									{#each slot.alternateExercises as alt}
										{#if slot.availableExerciseIds.includes(alt.id) && slot.previewTargetsByExerciseId[alt.id]}
											<div class="space-y-0.5">
												<div class="text-xs {slot.suggestedExerciseId === alt.id ? 'text-accent' : 'text-text-muted'}">
													{alt.name}: {formatPlannedSetSummary(slot, slot.previewTargetsByExerciseId[alt.id])}
												</div>
												{#if slot.previousPerformanceByExerciseId?.[alt.id]}
													<p class="text-[11px] text-text-muted">Last: {formatLastPerformanceSummary(slot, alt, slot.previousPerformanceByExerciseId[alt.id])}</p>
												{/if}
											</div>
										{/if}
									{/each}
								{:else}
									{@const nextExerciseId = slot.availableExerciseIds[0]}
									{@const preview = nextExerciseId ? slot.previewTargetsByExerciseId[nextExerciseId] : undefined}
									{@const previousPerformance = nextExerciseId ? slot.previousPerformanceByExerciseId?.[nextExerciseId] : undefined}
									{#if preview}
										<div class="space-y-0.5">
											<div class="text-xs text-text-muted">Session target: {formatPlannedSetSummary(slot, preview)}</div>
											{#if previousPerformance}
												<p class="text-[11px] text-text-muted">Last: {formatLastPerformanceSummary(slot, slot.exercise, previousPerformance)}</p>
											{/if}
										</div>
									{/if}
								{/if}
							</div>
						{/if}
						<div class="flex gap-2 flex-wrap">
							{#if slot.type === 'alternating' && slot.alternateExercises && slot.alternateExercises.length > 0}
								{#if slot.availableExerciseIds.includes(slot.exerciseId)}
									<button
										onclick={() => startExercise(slot, slot.exerciseId)}
										class="flex-1 bg-accent/20 text-accent py-2 rounded-lg text-sm font-medium
											{slot.suggestedExerciseId === slot.exerciseId ? 'ring-1 ring-accent' : ''}"
									>
										{slot.exercise?.name}
									</button>
								{/if}
								{#each slot.alternateExercises as alt}
									{#if slot.availableExerciseIds.includes(alt.id)}
										<button
											onclick={() => startExercise(slot, alt.id)}
											class="flex-1 bg-accent/20 text-accent py-2 rounded-lg text-sm font-medium
												{slot.suggestedExerciseId === alt.id ? 'ring-1 ring-accent' : ''}"
										>
											{alt.name}
										</button>
									{/if}
								{/each}
							{:else}
								<button
									onclick={() => startExercise(slot)}
									class="flex-1 bg-accent hover:bg-accent-hover text-white py-2 rounded-lg text-sm font-medium transition-colors"
								>
									Start
								</button>
							{/if}
							<button
								onclick={() => handleSkipExercise(slot)}
								class="bg-dark-surface text-text-muted hover:text-text-secondary py-2 px-3 rounded-lg text-sm transition-colors"
							>
								Skip
							</button>
							{#if substituteOptions.length > 0}
								<button
									onclick={() => openSubstitutePicker(slot)}
									class="bg-dark-surface text-text-muted hover:text-accent py-2 px-3 rounded-lg text-sm transition-colors"
								>
									Substitute
								</button>
							{/if}
						</div>
						{#if showSubstituteBySlotId[slot.id] && substituteOptions.length > 0}
							{@const substituteDraft = substituteDraftsBySlotId[slot.id]}
							{@const selectedSubstituteExercise = getSelectedSubstituteExercise(slot.id)}
							<div class="mt-3 rounded-lg border border-dark-border bg-dark-surface p-3 space-y-3">
								<div class="text-xs text-text-muted">Choose a replacement from your exercise list for this slot.</div>
								<select
									value={substituteExerciseIdsBySlotId[slot.id] ?? substituteOptions[0]?.id}
									onchange={(event) => {
										const nextExerciseId = (event.currentTarget as HTMLSelectElement).value;
										substituteExerciseIdsBySlotId = {
											...substituteExerciseIdsBySlotId,
											[slot.id]: nextExerciseId
										};
										const nextExercise = allExercises.find(exercise => exercise.id === nextExerciseId);
										if (substituteDraft && nextExercise?.isBodyweight) {
											substituteDraft.targetWeight = 0;
										}
									}}
									class="w-full bg-dark-card text-text-primary px-3 py-2 rounded-lg border border-dark-border focus:border-accent focus:outline-none"
								>
									{#each substituteOptions as exercise}
										<option value={exercise.id}>{exercise.name}</option>
									{/each}
								</select>
								{#if substituteDraft}
									<div class="space-y-2">
										<p class="text-xs text-text-secondary">Set style</p>
										<div class="flex gap-2">
											<button
												onclick={() => substituteDraft.progressionMode = 'standard'}
												class="flex-1 rounded-lg border px-3 py-2 text-sm transition-colors {substituteDraft.progressionMode === 'standard' ? 'border-accent bg-accent/10 text-accent' : 'border-dark-border text-text-secondary'}"
											>
												Standard
											</button>
											<button
												onclick={() => substituteDraft.progressionMode = 'myoreps'}
												class="flex-1 rounded-lg border px-3 py-2 text-sm transition-colors {substituteDraft.progressionMode === 'myoreps' ? 'border-accent bg-accent/10 text-accent' : 'border-dark-border text-text-secondary'}"
											>
												Myoreps
											</button>
										</div>
										{#if substituteDraft.progressionMode === 'myoreps'}
											<div class="grid grid-cols-2 gap-2">
												<div>
													<p class="block text-xs text-text-secondary mb-1">Activation reps</p>
													<input type="number" bind:value={substituteDraft.myoActivationTargetReps} min="1" max="100" aria-label="Substitute activation target reps" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border" />
												</div>
												<div>
													<p class="block text-xs text-text-secondary mb-1">Mini-set reps</p>
													<input type="number" bind:value={substituteDraft.myoMiniSetTargetReps} min="1" max="100" aria-label="Substitute mini-set target reps" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border" />
												</div>
												<div>
													<p class="block text-xs text-text-secondary mb-1">Mini-sets</p>
													<input type="number" bind:value={substituteDraft.myoMiniSetCount} min="1" max="12" aria-label="Substitute myorep mini-set count" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border" />
												</div>
												<div>
													<p class="block text-xs text-text-secondary mb-1">Weight</p>
													<input type="number" bind:value={substituteDraft.targetWeight} min="0" step="0.5" disabled={selectedSubstituteExercise?.isBodyweight ?? false} aria-label="Substitute target weight" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border disabled:text-text-muted" />
												</div>
											</div>
										{:else}
											<div class="grid grid-cols-3 gap-2">
												<div>
													<p class="block text-xs text-text-secondary mb-1">Sets</p>
													<input type="number" bind:value={substituteDraft.targetSets} min="1" max="20" aria-label="Substitute set count" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border" />
												</div>
												<div>
													<p class="block text-xs text-text-secondary mb-1">Reps</p>
													<input type="number" bind:value={substituteDraft.targetReps} min="1" max="100" aria-label="Substitute target reps" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border" />
												</div>
												<div>
													<p class="block text-xs text-text-secondary mb-1">Weight</p>
													<input type="number" bind:value={substituteDraft.targetWeight} min="0" step="0.5" disabled={selectedSubstituteExercise?.isBodyweight ?? false} aria-label="Substitute target weight" class="w-full bg-dark-card px-3 py-2 rounded-lg border border-dark-border disabled:text-text-muted" />
												</div>
											</div>
										{/if}
										{#if selectedSubstituteExercise?.isBodyweight}
											<p class="text-xs text-text-muted">This exercise is marked as bodyweight, so weight stays at 0.</p>
										{/if}
									</div>
								{/if}
								<div class="flex gap-2">
									<button
										onclick={() => handleStartSubstitute(slot)}
										class="flex-1 bg-accent hover:bg-accent-hover text-white py-2 rounded-lg text-sm font-medium transition-colors"
									>
										Start substitute
									</button>
									<button
										onclick={() => closeSubstitutePicker(slot.id)}
										class="px-4 bg-dark-card text-text-secondary py-2 rounded-lg text-sm"
									>
										Cancel
									</button>
								</div>
							</div>
						{/if}
					{/if}
				</div>
			{/each}
		</div>

		<div class="mt-4 space-y-3">
			{#if extraLogs.length > 0}
				<div class="text-xs uppercase tracking-wide text-text-muted px-1">Extra Exercises</div>
				{#each extraLogs as log}
					<div class="bg-dark-card rounded-xl p-4 border-l-4 {log.finishedAt ? 'border-success' : 'border-warning'}">
						<div class="flex items-center justify-between mb-2">
							<div>
								<span class="font-medium">{getLogDisplayName(log)}</span>
								<span class="text-text-muted text-xs ml-1">(extra)</span>
							</div>
							<span class="text-sm {log.finishedAt ? 'text-success' : 'text-warning'}">{log.finishedAt ? '✓ Done' : 'In progress'}</span>
						</div>
						<div class="text-text-secondary text-xs mb-3">
							{formatCompletedLogSummary(null, log, false)}
						</div>
						<button
							onclick={() => goto(`/workout/${session!.id}/exercise/${log.id}`)}
							class="w-full bg-dark-surface text-accent py-2 rounded-lg text-sm font-medium"
						>
							{log.finishedAt ? 'Edit' : 'Resume'}
						</button>
					</div>
				{/each}
			{/if}

			{#if showAddExercise}
				{@const selectedExtraExercise = getSelectedExtraExercise()}
				<div class="bg-dark-card rounded-xl p-4 border border-accent space-y-3">
					<div class="text-xs text-text-muted">Pick an exercise from your saved list and set this session's targets.</div>
					<select
						value={extraExerciseId}
						onchange={(event) => handleExtraExerciseSelection((event.currentTarget as HTMLSelectElement).value)}
						class="w-full bg-dark-surface text-text-primary px-3 py-2 rounded-lg border border-dark-border focus:border-accent focus:outline-none"
					>
						<option value="">Select exercise</option>
						{#each allExercises as exercise}
							<option value={exercise.id}>{exercise.name}</option>
						{/each}
					</select>
					<div class="space-y-2">
						<p class="text-xs text-text-secondary">Set style</p>
						<div class="flex gap-2">
							<button
								onclick={() => extraExerciseDraft.progressionMode = 'standard'}
								class="flex-1 rounded-lg border px-3 py-2 text-sm transition-colors {extraExerciseDraft.progressionMode === 'standard' ? 'border-accent bg-accent/10 text-accent' : 'border-dark-border text-text-secondary'}"
							>
								Standard
							</button>
							<button
								onclick={() => extraExerciseDraft.progressionMode = 'myoreps'}
								class="flex-1 rounded-lg border px-3 py-2 text-sm transition-colors {extraExerciseDraft.progressionMode === 'myoreps' ? 'border-accent bg-accent/10 text-accent' : 'border-dark-border text-text-secondary'}"
							>
								Myoreps
							</button>
						</div>
						{#if extraExerciseDraft.progressionMode === 'myoreps'}
							<div class="grid grid-cols-2 gap-2">
								<div>
									<p class="block text-xs text-text-secondary mb-1">Activation reps</p>
									<input type="number" bind:value={extraExerciseDraft.myoActivationTargetReps} min="1" max="100" aria-label="Extra exercise activation target reps" class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border" />
								</div>
								<div>
									<p class="block text-xs text-text-secondary mb-1">Mini-set reps</p>
									<input type="number" bind:value={extraExerciseDraft.myoMiniSetTargetReps} min="1" max="100" aria-label="Extra exercise mini-set target reps" class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border" />
								</div>
								<div>
									<p class="block text-xs text-text-secondary mb-1">Mini-sets</p>
									<input type="number" bind:value={extraExerciseDraft.myoMiniSetCount} min="1" max="12" aria-label="Extra exercise myorep mini-set count" class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border" />
								</div>
								<div>
									<p class="block text-xs text-text-secondary mb-1">Weight</p>
									<input type="number" bind:value={extraExerciseDraft.targetWeight} min="0" step="0.5" disabled={selectedExtraExercise?.isBodyweight ?? false}
										aria-label="Extra exercise target weight"
										class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border disabled:text-text-muted" />
								</div>
							</div>
						{:else}
							<div class="grid grid-cols-3 gap-2">
								<div>
									<p class="block text-xs text-text-secondary mb-1">Sets</p>
									<input type="number" bind:value={extraExerciseDraft.targetSets} min="1" max="20" aria-label="Extra exercise set count" class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border" />
								</div>
								<div>
									<p class="block text-xs text-text-secondary mb-1">Reps</p>
									<input type="number" bind:value={extraExerciseDraft.targetReps} min="1" max="100" aria-label="Extra exercise target reps" class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border" />
								</div>
								<div>
									<p class="block text-xs text-text-secondary mb-1">Weight</p>
									<input type="number" bind:value={extraExerciseDraft.targetWeight} min="0" step="0.5" disabled={selectedExtraExercise?.isBodyweight ?? false}
										aria-label="Extra exercise target weight"
										class="w-full bg-dark-surface px-3 py-2 rounded-lg border border-dark-border disabled:text-text-muted" />
								</div>
							</div>
						{/if}
					</div>
					{#if selectedExtraExercise?.isBodyweight}
						<div class="text-xs text-text-muted">This exercise is marked as bodyweight, so weight stays at 0.</div>
					{/if}
					<div class="flex gap-2">
						<button onclick={handleAddExercise} disabled={!extraExerciseId} class="flex-1 bg-accent hover:bg-accent-hover disabled:bg-dark-surface text-white py-2 rounded-lg text-sm font-medium transition-colors">
							Start extra exercise
						</button>
						<button onclick={resetAddExerciseForm} class="px-4 bg-dark-surface text-text-secondary py-2 rounded-lg text-sm">
							Cancel
						</button>
					</div>
				</div>
			{:else}
				<button
					onclick={() => showAddExercise = true}
					class="w-full bg-dark-card text-accent py-3 rounded-xl border border-dashed border-dark-border hover:border-accent transition-colors"
				>
					+ Add Exercise From List
				</button>
			{/if}
		</div>

		<button
			onclick={handleFinishWorkout}
			class="w-full mt-6 bg-success hover:bg-green-600 text-white font-bold py-3.5 rounded-lg transition-colors"
		>
			Finish Workout
		</button>
	{/if}
</div>
