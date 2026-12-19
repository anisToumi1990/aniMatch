import { APP_NAME } from '@/constants/Brand';

/**
 * Legal + support pages: shared facts. The texts are a DRAFT for legal review (docs/legal-pages.md).
 * Fill in the two placeholders before launch.
 */
export const LEGAL_COMPANY = 'Trabelsi Consulting S.L.';
export const LEGAL_ADDRESS = 'Plaça de Gal·la Placídia 5, 08006 Barcelona, Spain';
export const LEGAL_NIF = 'B23991235';
export const SUPPORT_EMAIL = 'support@animatchaura.com';
/** Shown at the top of each page. Change it whenever a text changes. */
export const LEGAL_LAST_UPDATED = '19 December 2026';

/**
 * Required checkbox before every payment (match unlock and subscription). The agreement is stored
 * with the purchase (purchase_consents). Bump the version, here and in
 * supabase/functions/_shared/consent.ts, when the wording changes.
 */
export const WITHDRAWAL_CONSENT_TEXT =
  'I want access right away and I understand I lose my 14-day right of withdrawal once access starts.';
export const WITHDRAWAL_CONSENT_VERSION = 'v1';
/** Public web app: the auth emails link here (absolute URLs). */
export const LEGAL_SITE_ORIGIN = 'https://animatch-df5b1.web.app';

export const LEGAL_APP_NAME = APP_NAME;

export type LegalRoute = '/privacy' | '/terms' | '/support';

/** One block of a page: a heading, then paragraphs and / or a bullet list. */
export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface LegalDocument {
  title: string;
  intro?: string;
  sections: LegalSection[];
}
