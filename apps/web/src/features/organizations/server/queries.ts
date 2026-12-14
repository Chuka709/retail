import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type OrgSummary = {
  id: string;
  slug: string;
  display_name: string;
  status: 'onboarding' | 'active' | 'suspended' | 'archived';
  onboarding_step: number;
};

/** Хэрэглэгчийн байгууллагууд (RLS: зөвхөн гишүүн). */
export const getMyOrganizations = cache(async (): Promise<OrgSummary[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('organizations')
    .select('id, slug, display_name, status, onboarding_step')
    .neq('status', 'archived')
    .order('created_at');
  return (data ?? []) as OrgSummary[];
});

export type OnboardingOrg = OrgSummary & {
  industry: string;
  description: string | null;
  founded_year: number | null;
  legal_name: string;
  registry_no: string | null;
  is_vat_payer: boolean;
  is_city_tax_payer: boolean;
  contacts: Record<string, unknown>;
  address: Record<string, unknown>;
  branding: Record<string, unknown>;
};

export const getOnboardingOrg = cache(async (slug: string): Promise<OnboardingOrg | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('organizations')
    .select(
      'id, slug, display_name, status, onboarding_step, industry, description, founded_year, legal_name, registry_no, is_vat_payer, is_city_tax_payer, contacts, address, branding',
    )
    .eq('slug', slug)
    .maybeSingle();
  return (data as OnboardingOrg | null) ?? null;
});

export type SessionContext = {
  organization: {
    id: string;
    slug: string;
    display_name: string;
    status: OrgSummary['status'];
    onboarding_step: number;
    industry: string;
    branding: { primary?: string; palette?: unknown; logo_light?: string; logo_dark?: string };
  };
  membership: { id: string; display_name: string | null } | null;
  is_support: boolean;
  permissions: string[];
  branch_permissions: string[];
  branches: { id: string; code: string; name: string }[];
};

/** [org]/layout.tsx: нэг RPC (03 §5 get_session_context). Гишүүн биш бол null. */
export const getSessionContext = cache(async (slug: string): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_session_context', { p_slug: slug });
  if (error || !data) return null;
  return data as SessionContext;
});
