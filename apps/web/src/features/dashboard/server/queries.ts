import 'server-only';
import { cache } from 'react';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { type DashParams, rpcArgs } from '../lib/params';
import type { DashboardData } from '../lib/types';

export type DashboardResult = { data: DashboardData; error: null } | { data: null; error: 'noAccess' | string };

/**
 * Хянах самбар: нэг RPC (public.dashboard) бүх виджетийн өгөгдлийг нэгтгэлийн хүснэгтээс авна.
 * Free plan: түүхий борлуулалтыг уншихгүй, 1 жилийн муж ~40 КБ. Өртөг эрхгүйд null ирнэ.
 */
export const getDashboard = cache(async (orgId: string, s: DashParams): Promise<DashboardResult> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('dashboard', { p_org: orgId, p: rpcArgs(s) });
  if (error || !data) {
    if (error?.code === '42501') return { data: null, error: 'noAccess' };
    return { data: null, error: errorKey(error) };
  }
  return { data: data as DashboardData, error: null };
});

/**
 * Байгууллагад нэг ч өдрийн борлуулалт орсон эсэх (эхлэх алхмыг сонгосон хугацаа хоосон үед нуухад).
 * Индексээр 1 мөр уншина.
 */
export const hasAnySales = cache(async (orgId: string): Promise<boolean> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('daily_branch_sales')
    .select('business_date')
    .eq('organization_id', orgId)
    .limit(1);
  return (data?.length ?? 0) > 0;
});
