import { LegalPage } from '@/components/legal/LegalPage';
import { TERMS } from '@/constants/legal/terms';

/** Public page (also signed out): AuthGuard lets the segment through. */
export default function TermsScreen() {
  return <LegalPage document={TERMS} current="/terms" />;
}
