'use client';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import type { StepState } from '../server/actions';

type Action = (prev: StepState, form: FormData) => Promise<StepState>;

/**
 * Алхмын маягт: серверийн action + орчуулсан талбарын алдаа.
 * Алдаа гарвал сервер илгээсэн утгыг буцаана; `formKey`-ээр маягтыг дахин mount хийж утгыг сэргээнэ.
 */
export function useStepForm(action: Action) {
  const t = useTranslations();
  const [state, formAction] = useActionState<StepState, FormData>(action, null);
  const failed = state && !state.ok ? state : null;
  const fieldError = (name: string): string | undefined => {
    const key = failed?.fieldErrors?.[name]?.[0];
    return key ? t(key) : undefined;
  };
  const value = (name: string, fallback: string | null | undefined = ''): string =>
    state?.values?.[name] ?? fallback ?? '';
  return { formAction, fieldError, value, formCode: failed?.code, formKey: state?.at ?? 0 };
}
