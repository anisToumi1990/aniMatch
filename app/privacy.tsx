import { LegalPage } from '@/components/legal/LegalPage';
import { PRIVACY } from '@/constants/legal/privacy';

/** Public page (also signed out): AuthGuard lets the segment through. */
export default function PrivacyScreen() {
  return <LegalPage document={PRIVACY} current="/privacy" />;
}
