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
