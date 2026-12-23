import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, ReactNode } from 'react';
import { useRouter } from 'expo-router';
import {
  fetchAnimalAura,
  fetchLatestQuizResult,
  updateUserCompatibilityResults,
  AnimalAura,
} from '../lib/supabase/quiz';
import {
  fetchAnimalTraitProfiles,
  fetchQuizV2Questions,
  submitQuizV2Result,
  QUIZ_V2_VERSION,
  QuizV2AnswerRecord,
} from '../lib/supabase/quizV2';
import { TraitScores } from '../lib/quizV2Scoring';
import {
  EMPTY_QUIZ_V2_SESSION,
  QuizV2Step,
  areAllStepsAnswered,
  getMainQuestionCount,
  getQuizV2Outcome,
  quizV2SessionReducer,
} from '../lib/quizV2Session';
import {
  PendingGuestResult,
  clearPendingGuestResult,
  loadPendingGuestResult,
  savePendingGuestResult,
} from '../lib/guestQuiz';
import { decidePendingQuiz, readPendingQuizMetadata } from '../lib/pendingQuiz';
import { clearPendingQuizMetadata } from '../lib/supabase/signUpFlow';
import { useAuth } from './AuthContext';

interface QuizContextType {
  // Quiz v2 session
  currentStep: QuizV2Step | null;
  currentIndex: number;
  stepCount: number;
  mainQuestionCount: number;
  tieBreakerNumber: number | null;
  selectedOptionId: number | null;
  isLastStep: boolean;
  allAnswered: boolean;
  isLoading: boolean;
  error: string | null;

  // Result
  isQuizComplete: boolean;
  animalAura: AnimalAura | null;
  isPreviousResult: boolean;
  /** Version of the latest saved result: 1 (old quiz), 2, or null (none / not loaded). */
  latestQuizVersion: number | null;

  // Navigation helper
  directNavigateToQuiz: boolean;
  setDirectNavigateToQuiz: (value: boolean) => void;

  // Actions
  loadQuiz: () => Promise<void>;
  goToNextQuestion: () => void;
  goToPreviousQuestion: () => void;
  selectOption: (questionId: number, optionId: number) => void;
  /**
   * On the last step: asks a tie-breaker if needed, otherwise saves the result.
   * Signed out (guest quiz): keeps the result on this device and opens the teaser.
   */
  finishQuiz: () => Promise<void>;
  resetQuiz: () => void;

  // Guest result found after sign-in, while the user already has a result.
  /**
   * True once the sign-in work for this user is done: latest result loaded and the pending quiz
   * saved or dropped. The invite claimer waits for it, so the match can be computed.
   */
  isSignInSettled: boolean;
  /** A pending quiz was saved after sign-in (the result screen is opening). */
  didSavePendingQuiz: boolean;
  hasGuestResultConflict: boolean;
  isSavingGuestResult: boolean;
  /** Yes = save the guest result as a retake, No = keep the current one. Clears it either way. */
  resolveGuestResultConflict: (useGuestResult: boolean) => Promise<void>;
}

const QuizContext = createContext<QuizContextType | undefined>(undefined);

export function QuizProvider({ children }: { children: ReactNode }) {
  const { session, isEmailConfirmed } = useAuth();
  const userId = session?.user?.id;
  // Read inside the sign-in effect without re-running it when the session object refreshes.
  const userMetadataRef = useRef<unknown>(undefined);
  userMetadataRef.current = session?.user?.user_metadata;
  const router = useRouter();

  const [quiz, dispatch] = useReducer(quizV2SessionReducer, EMPTY_QUIZ_V2_SESSION);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isQuizComplete, setIsQuizComplete] = useState(false);
  const [animalAura, setAnimalAura] = useState<AnimalAura | null>(null);
  const [isPreviousResult, setIsPreviousResult] = useState(false);
  const [latestQuizVersion, setLatestQuizVersion] = useState<number | null>(null);

  // Navigation helper to enable direct navigation to quiz tab
  const [directNavigateToQuiz, setDirectNavigateToQuiz] = useState(false);

  // Guest result waiting for the user's answer (they already have a result).
  const [guestResultConflict, setGuestResultConflict] = useState<PendingGuestResult | null>(null);
  const [isSavingGuestResult, setIsSavingGuestResult] = useState(false);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [didSavePendingQuiz, setDidSavePendingQuiz] = useState(false);
  // The guest result being saved / asked about, so effect re-runs don't save it twice.
  const handledGuestResultRef = useRef<string | null>(null);

  // Reset quiz state when user changes
  useEffect(() => {
    dispatch({ type: 'reset' });
    setIsQuizComplete(false);
    setAnimalAura(null);
    setIsPreviousResult(false);
    setLatestQuizVersion(null);
    setDirectNavigateToQuiz(false);
    setGuestResultConflict(null);
    setSettledKey(null);
    setDidSavePendingQuiz(false);
  }, [userId]);

  const loadQuiz = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    dispatch({ type: 'reset' });
    try {
      const [questions, profiles] = await Promise.all([fetchQuizV2Questions(), fetchAnimalTraitProfiles()]);
      if (profiles.length === 0) throw new Error('The quiz is not available right now. Please try again later.');
      dispatch({ type: 'loaded', questions, profiles });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred loading the quiz');
      console.error('Error loading quiz:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const goToNextQuestion = useCallback(() => dispatch({ type: 'next' }), []);
  const goToPreviousQuestion = useCallback(() => dispatch({ type: 'back' }), []);
  const selectOption = useCallback((questionId: number, optionId: number) => {
    dispatch({ type: 'select', questionId, optionId });
  }, []);

  /**
   * Saves a v2 result for the signed-in user (a new row, so it replaces the current one
   * like a retake), refreshes match scores and opens the result screen.
   * Used by the quiz and by a guest result saved after sign-in.
   */
  const saveQuizResult = useCallback(
    async (currentUserId: string, auraId: number, answers: QuizV2AnswerRecord[], traitScores: TraitScores) => {
      await submitQuizV2Result(currentUserId, auraId, answers, traitScores);
      const aura = await fetchAnimalAura(auraId);
      // Same flow as before: refresh match scores (match_ready notifications come from the database).
      await updateUserCompatibilityResults(currentUserId, auraId);
      setAnimalAura(aura);
      setIsQuizComplete(true);
      setIsPreviousResult(false);
      setLatestQuizVersion(QUIZ_V2_VERSION);
      // Let the state updates land before navigating.
      setTimeout(() => router.replace('/(tabs)/results'), 100);
    },
    [router]
  );

  // Load the user's latest quiz result when they sign in, then pick up a guest result if there is one.
  useEffect(() => {
    if (!userId) return;
    let isCancelled = false;
    setIsLoading(true);
    fetchLatestQuizResult(userId)
      .then(async latestResult => {
        if (isCancelled) return;
        if (latestResult?.animal_aura) {
          setAnimalAura(latestResult.animal_aura);
          setIsQuizComplete(true);
          setIsPreviousResult(true);
          // Rows saved before the v2 migration have no quiz_version: they're v1.
          setLatestQuizVersion(latestResult.quiz_version ?? 1);
        } else {
          setAnimalAura(null);
          setIsQuizComplete(false);
          setIsPreviousResult(false);
          setLatestQuizVersion(null);
        }

        // Wait for a confirmed email (verification screen) before saving anything.
        if (!isEmailConfirmed) return;

        // The quiz saved in the account's own metadata at sign-up comes first. The copy on this
        // device is only a fallback: a phone may be shared, so it is never used when the account
        // carries its own (or a discarded) entry.
        const metadata = readPendingQuizMetadata(userMetadataRef.current);
        const local = metadata.hasEntry ? null : await loadPendingGuestResult();
        if (isCancelled) return;
        const decision = decidePendingQuiz({
          metadata,
          local,
          hasExistingResult: Boolean(latestResult?.animal_aura),
        });
        if (decision.action === 'none') return;

        const decisionKey =
          decision.action === 'discard'
            ? `${userId}:discard`
            : `${userId}:${decision.source}:${decision.result.completedAt}`;
        if (handledGuestResultRef.current === decisionKey) return;
        handledGuestResultRef.current = decisionKey;

        if (decision.action === 'discard') {
          // The account already has a result (or the entry is unusable): never overwrite it.
          await clearPendingQuizMetadata();
          return;
        }
        if (decision.action === 'ask') {
          // Result from this device while the account has one: ask before replacing it (GuestResultPrompt).
          setGuestResultConflict(decision.result);
          return;
        }
        try {
          const { auraId, answers, traitScores } = decision.result;
          await saveQuizResult(userId, auraId, answers, traitScores);
          setDidSavePendingQuiz(true);
          if (decision.source === 'metadata') await clearPendingQuizMetadata();
          else await clearPendingGuestResult();
        } catch (err) {
          // Kept (metadata or device): tried again on the next sign-in or app start.
          handledGuestResultRef.current = null;
          console.error('Error saving guest quiz result:', err);
        }
      })
      .catch(err => {
        // Don't show an error on login, just start without a result.
        console.error('Error loading latest quiz result:', err);
        if (isCancelled) return;
        setAnimalAura(null);
        setIsQuizComplete(false);
        setIsPreviousResult(false);
      })
      .finally(() => {
        if (isCancelled) return;
        setIsLoading(false);
        setSettledKey(`${userId}:${isEmailConfirmed}`);
      });
    return () => {
      isCancelled = true;
    };
  }, [userId, isEmailConfirmed, saveQuizResult]);

  const resolveGuestResultConflict = useCallback(
    async (useGuestResult: boolean) => {
      const pending = guestResultConflict;
      if (!pending) return;
      if (!useGuestResult || !userId) {
        setGuestResultConflict(null);
        await clearPendingGuestResult();
        return;
      }
      setIsSavingGuestResult(true);
      try {
        await saveQuizResult(userId, pending.auraId, pending.answers, pending.traitScores);
        setGuestResultConflict(null);
        await clearPendingGuestResult();
      } catch (err) {
        console.error('Error saving guest quiz result:', err);
        throw err;
      } finally {
        setIsSavingGuestResult(false);
      }
    },
    [guestResultConflict, userId, saveQuizResult]
  );

  const finishQuiz = async () => {
    setError(null);
    if (!areAllStepsAnswered(quiz)) {
      setError('Please answer all questions before submitting');
      return;
    }

    let outcome;
    try {
      outcome = getQuizV2Outcome(quiz);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not calculate your aura');
      return;
    }
    if (outcome.status === 'incomplete') {
      setError('Please answer all questions before submitting');
      return;
    }
    if (outcome.status === 'needsTieBreaker') {
      dispatch({ type: 'addTieBreaker', trait: outcome.trait });
      return;
    }

    setIsLoading(true);
    try {
      if (!userId) {
        // Guest quiz: nothing goes to Supabase until sign-up / login.
        await savePendingGuestResult({
          auraId: outcome.auraId,
          answers: outcome.answers,
          traitScores: outcome.traitScores,
          completedAt: new Date().toISOString(),
        });
        router.replace('/aura-ready');
        return;
      }
      await saveQuizResult(userId, outcome.auraId, outcome.answers, outcome.traitScores);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred submitting your answers');
      console.error('Error submitting quiz:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Reset the quiz to start over (Retake screen)
  const resetQuiz = () => {
    setIsQuizComplete(false);
    setAnimalAura(null);
    setIsPreviousResult(false);
    setDirectNavigateToQuiz(true);
    loadQuiz();
  };

  const currentStep = quiz.steps[quiz.index] ?? null;
  const mainQuestionCount = getMainQuestionCount(quiz);
  const selectedOptionId = currentStep ? quiz.answers[currentStep.questionId] ?? null : null;

  const value: QuizContextType = {
    currentStep,
    currentIndex: quiz.index,
    stepCount: quiz.steps.length,
    mainQuestionCount,
    tieBreakerNumber: currentStep?.isTiebreaker ? quiz.index - mainQuestionCount + 1 : null,
    selectedOptionId,
    isLastStep: quiz.steps.length > 0 && quiz.index === quiz.steps.length - 1,
    allAnswered: areAllStepsAnswered(quiz),
    isLoading,
    error,
    isQuizComplete,
    animalAura,
    isPreviousResult,
    latestQuizVersion,
    directNavigateToQuiz,
    setDirectNavigateToQuiz,
    loadQuiz,
    goToNextQuestion,
    goToPreviousQuestion,
    selectOption,
    finishQuiz,
    resetQuiz,
    isSignInSettled: Boolean(userId) && settledKey === `${userId}:${isEmailConfirmed}`,
    didSavePendingQuiz,
    hasGuestResultConflict: guestResultConflict !== null,
    isSavingGuestResult,
    resolveGuestResultConflict,
  };

  return <QuizContext.Provider value={value}>{children}</QuizContext.Provider>;
}

export function useQuiz() {
  const context = useContext(QuizContext);
  if (context === undefined) {
    throw new Error('useQuiz must be used within a QuizProvider');
  }
  return context;
}
