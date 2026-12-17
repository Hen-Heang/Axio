import { cookies } from 'next/headers';
import { MODE_COOKIE, parseMode, type Mode } from '@/lib/mode';

/** The mode of the page being rendered. */
export async function pageMode(): Promise<Mode> {
  return parseMode((await cookies()).get(MODE_COOKIE)?.value);
}
