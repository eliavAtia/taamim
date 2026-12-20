import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AdaptiveAttemptOutcome,
  AdaptiveExercise,
  AdaptiveSessionOptions,
  AntiFrustrationAction,
  LearnerAdaptiveState,
  SkillChannel,
} from '@taamim/shared-types';
import { useAuth } from '../context/AuthContext';
import {
  getRetryAction,
  generateAdaptiveSession,
  pickDistractor,
  recordAdaptiveAttempt,
  resetSessionRetries,
  updateSessionCooldowns,
} from '../utils/adaptiveEngine';
import { readAdaptiveState, writeAdaptiveState } from '../utils/adaptiveStorage';
import { getLearnedTropeNames, isFreeWordChallengeUnlocked } from '../utils/lessonBuilder';

export function useAdaptiveLearning() {
  const { user, completedLessonKeys = [], completedParts = {} } = useAuth();
  const userId = user?.id || 'guest-local';

  const [adaptiveState, setAdaptiveState] = useState<LearnerAdaptiveState>(() =>
    readAdaptiveState(userId),
  );
  // Session-scoped cooldowns live only in memory and are never persisted to storage.
  const [sessionCooldowns, setSessionCooldowns] = useState<Record<string, SkillChannel[]>>({});
  const stateRef = useRef<LearnerAdaptiveState>(adaptiveState);
  stateRef.current = adaptiveState;

  useEffect(() => {
    const loaded = readAdaptiveState(userId);
    stateRef.current = loaded;
    setAdaptiveState(loaded);
    setSessionCooldowns({});
  }, [userId]);

  const recordAttempt = useCallback(
    (outcome: AdaptiveAttemptOutcome): LearnerAdaptiveState => {
      const nextState = recordAdaptiveAttempt(stateRef.current, outcome);
      stateRef.current = nextState;
      setAdaptiveState(nextState);
      writeAdaptiveState(userId, nextState);
      setSessionCooldowns((prevCooldowns) =>
        updateSessionCooldowns(prevCooldowns, nextState, outcome),
      );
      return nextState;
    },
    [userId],
  );

  const startNewSession = useCallback(() => {
    const reset = resetSessionRetries(stateRef.current);
    stateRef.current = reset;
    setSessionCooldowns({});
    setAdaptiveState(reset);
  }, []);

  const getRetryGuidance = useCallback(
    (
      tropeId: string,
      primaryIssue?: string | null,
      isTechnicalError: boolean = false,
      stateOverride?: LearnerAdaptiveState,
      comboParts?: string[],
      channel?: SkillChannel,
    ): AntiFrustrationAction =>
      getRetryAction(
        stateOverride ?? adaptiveState,
        tropeId,
        primaryIssue,
        isTechnicalError,
        comboParts,
        channel,
      ),
    [adaptiveState],
  );

  const buildReviewSession = useCallback(
    (options?: AdaptiveSessionOptions): AdaptiveExercise[] => {
      const learned = getLearnedTropeNames(completedLessonKeys ?? [], completedParts ?? {});
      const freeWordUnlocked =
        options?.freeWordUnlocked ??
        isFreeWordChallengeUnlocked(completedLessonKeys ?? [], completedParts ?? {});
      return generateAdaptiveSession(adaptiveState, learned, {
        ...options,
        freeWordUnlocked,
        cooldownChannelsByTrope: options?.cooldownChannelsByTrope ?? sessionCooldowns,
      });
    },
    [adaptiveState, completedLessonKeys, completedParts, sessionCooldowns],
  );

  const pickContrastDistractor = useCallback(
    (targetTropeId: string, candidateTropeIds: string[], priorAlpha: number = 1.5) =>
      pickDistractor(targetTropeId, candidateTropeIds, adaptiveState.auditoryConfusionMatrix, priorAlpha),
    [adaptiveState.auditoryConfusionMatrix],
  );

  return {
    adaptiveState,
    sessionCooldowns,
    startNewSession,
    recordAttempt,
    getRetryGuidance,
    buildReviewSession,
    pickContrastDistractor,
  };
}
