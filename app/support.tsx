import { LegalPage } from '@/components/legal/LegalPage';
import { SUPPORT } from '@/constants/legal/support';

/** Public page (also signed out): AuthGuard lets the segment through. */
export default function SupportScreen() {
  return <LegalPage document={SUPPORT} current="/support" hasDate={false} />;
}
