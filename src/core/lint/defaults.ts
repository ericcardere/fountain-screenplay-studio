/**
 * Default lists, by language. The linter accepts both languages; suggestions offer
 * the language of the interface (see editing/completion.ts).
 */

import type { Locale } from './types';

export const TIMES_OF_DAY: Readonly<Record<Locale, readonly string[]>> = {
  en: [
    'DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'SUNRISE', 'SUNSET', 'NOON',
    'MIDNIGHT', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME TIME', 'SAME', 'MAGIC HOUR',
    'EARLY MORNING', 'LATE AFTERNOON', 'LATE NIGHT', 'TWILIGHT', 'NIGHTFALL',
  ],
  fr: [
    'JOUR', 'NUIT', 'MATIN', 'MATINÉE', 'PETIT MATIN', 'APRÈS-MIDI', 'SOIR', 'SOIRÉE', 'AUBE', 'AURORE',
    'CRÉPUSCULE', 'LEVER DU JOUR', 'LEVER DU SOLEIL', 'COUCHER DU SOLEIL', 'FIN DE JOURNÉE', 'MIDI',
    'MINUIT', 'CONTINU', 'SUITE', 'PLUS TARD', 'UN PEU PLUS TARD', 'MÊME MOMENT', 'AU MÊME MOMENT',
    'TOMBÉE DU JOUR', 'TOMBÉE DE LA NUIT', 'PETIT JOUR', "FIN D'APRÈS-MIDI", 'DÉBUT DE SOIRÉE',
    'FIN DE SOIRÉE', 'NUIT TOMBANTE',
  ],
};

/**
 * Times that only relate a scene to the one before (CONTINUOUS, SUITE…): not copied when
 * a heading without a time takes the time of an earlier scene.
 */
export const RELATIVE_TIMES: readonly string[] = [
  'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME TIME', 'SAME',
  'CONTINU', 'SUITE', 'PLUS TARD', 'UN PEU PLUS TARD', 'MÊME MOMENT', 'AU MÊME MOMENT',
];

/**
 * The usual extensions first (suggestions keep this order), then where the voice comes from
 * (phone, video call, radio, screen, recording…), thoughts, singing and language.
 */
export const CHARACTER_EXTENSIONS: Readonly<Record<Locale, readonly string[]>> = {
  en: [
    'V.O.', 'O.S.', 'O.C.', "CONT'D", 'CONT.', 'CONT', 'PRE-LAP', 'FILTERED',
    'ON PHONE', 'ON THE PHONE', 'PHONE', 'INTO PHONE', 'OVER PHONE', 'ON SPEAKER', 'SPEAKERPHONE',
    'ON VIDEO', 'VIDEO', 'VIDEO CALL', 'ON SCREEN', 'ON TV', 'TV', 'ON RADIO', 'ON THE RADIO', 'RADIO',
    'OVER RADIO', 'ON INTERCOM', 'INTERCOM', 'OVER INTERCOM', 'ON WALKIE', 'WALKIE-TALKIE', 'MEGAPHONE',
    'ON MIC', 'RECORDING', 'RECORDED', 'ON RECORDING', 'VOICEMAIL', 'ANSWERING MACHINE', 'TEXT', 'ON TEXT',
    'THOUGHTS', 'SINGING', 'SUBTITLED', 'IN ENGLISH', 'IN FRENCH', 'IN SPANISH',
  ],
  fr: [
    'OFF', 'HC', 'H.C.', 'SUITE', 'VOIX OFF', 'HORS CHAMP', 'IN',
    'AU TÉLÉPHONE', 'AU TÉL.', 'AU TEL', 'TÉLÉPHONE', 'TÉL.', 'EN VISIO', 'VISIO', 'EN VISIOCONFÉRENCE',
    'EN VIDÉO', 'VIDÉO', 'HAUT-PARLEUR', 'AU HAUT-PARLEUR', 'EN HAUT-PARLEUR', 'INTERPHONE', "À L'INTERPHONE",
    'TALKIE', 'AU TALKIE', 'TALKIE-WALKIE', 'MÉGAPHONE', 'AU MÉGAPHONE', 'MICRO', 'AU MICRO',
    'À LA RADIO', 'RADIO', 'À LA TÉLÉ', 'À LA TV', 'TÉLÉ', 'TV', "À L'ÉCRAN", 'ÉCRAN', "SUR L'ÉCRAN",
    'ENREGISTREMENT', 'ENREGISTRÉ', 'MESSAGE', 'MESSAGE VOCAL', 'RÉPONDEUR', 'SUR LE RÉPONDEUR', 'MESSAGERIE',
    'SMS', 'PAR SMS', 'TEXTO', 'PENSÉE', 'PENSÉES', 'EN PENSÉE', 'CHANTÉ', 'EN CHANTANT', 'SOUS-TITRÉ',
    'EN ANGLAIS', 'EN FRANÇAIS', 'EN ESPAGNOL', 'EN ALLEMAND', 'EN ITALIEN',
  ],
};

export const TRANSITIONS: Readonly<Record<Locale, readonly string[]>> = {
  en: ['FADE OUT', 'FADE TO BLACK', 'CUT TO BLACK', 'SMASH CUT', 'MATCH CUT', 'JUMP CUT', 'DISSOLVE'],
  fr: [
    'FONDU AU NOIR', 'FONDU ENCHAÎNÉ', 'FONDU', 'ENCHAÎNÉ', 'ENCHAÎNÉ SUR', 'COUPE FRANCHE', 'COUPE SUR',
    'CUT', 'NOIR', 'FERMETURE AU NOIR', 'RACCORD', 'SAUT',
  ],
};

/** What the linter accepts by default: English and French conventions. */
export const DEFAULT_TIMES_OF_DAY: readonly string[] = [...TIMES_OF_DAY.en, ...TIMES_OF_DAY.fr];
export const DEFAULT_CHARACTER_EXTENSIONS: readonly string[] = [...new Set([...CHARACTER_EXTENSIONS.en, ...CHARACTER_EXTENSIONS.fr])];
export const DEFAULT_TRANSITIONS: readonly string[] = [...TRANSITIONS.en, ...TRANSITIONS.fr];
