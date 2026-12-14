import 'server-only';
import { isValidSlug } from '@retail/shared/slug';
import { cookies } from 'next/headers';

/** Касс дээр байгууллагыг санах cookie (нууц биш, зөвхөн URL нэр). */
export const PIN_ORG_COOKIE = 'pin_org';

export async function readPinOrg(): Promise<string | undefined> {
  const v = (await cookies()).get(PIN_ORG_COOKIE)?.value;
  return v && isValidSlug(v) ? v : undefined;
}
