/**
 * The paper of the place where the computer is set: US Letter in the United States and
 * Canada, A4 everywhere else.
 *
 * Two signs are asked to agree, because each one alone is often wrong. The language of the
 * system carries a region ("en-us"), but many people outside the United States keep their
 * computer in American English. The time zone says where the computer is, but not where its
 * owner works. When the system gives no region, the time zone decides.
 */

import type { PaperSize } from './types';

/** The time zones of the United States and Canada (without those of the rest of the Americas). */
const LETTER_ZONES = new RegExp(
  '^(?:US/.+|Canada/.+|Pacific/Honolulu|America/(?:' +
    [
      'New_York|Detroit|Kentucky/.+|Louisville|Indiana/.+|Indianapolis|Chicago|Menominee|North_Dakota/.+|Denver|Boise|Phoenix',
      'Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak',
      'St_Johns|Halifax|Glace_Bay|Moncton|Goose_Bay|Blanc-Sablon|Toronto|Montreal|Nipigon|Thunder_Bay|Atikokan|Iqaluit|Pangnirtung',
      'Winnipeg|Rainy_River|Resolute|Rankin_Inlet|Regina|Swift_Current|Edmonton|Cambridge_Bay|Yellowknife|Inuvik|Creston',
      'Dawson_Creek|Fort_Nelson|Whitehorse|Dawson|Vancouver',
    ].join('|') +
    '))$',
);

/** The region of a language tag, in lower case: "us" for "en-US", "ca" for "fr_CA", undefined for "fr". */
function regionOf(locale: string | undefined): string | undefined {
  return locale?.split(/[-_]/).slice(1).find((part) => /^[a-z]{2}$/i.test(part))?.toLowerCase();
}

/** The paper for a system language ("en-us", when known) and a time zone ("America/New_York"). */
export function paperOfRegion(systemLocale: string | undefined, timeZone: string | undefined): PaperSize {
  if (!LETTER_ZONES.test(timeZone ?? '')) return 'a4';
  const region = regionOf(systemLocale);
  return region === undefined || region === 'us' || region === 'ca' ? 'letter' : 'a4';
}
