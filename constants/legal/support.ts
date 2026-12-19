import { LEGAL_APP_NAME, SUPPORT_EMAIL, type LegalDocument } from './index';

/** DRAFT for legal review (docs/legal-pages.md). */
export const SUPPORT: LegalDocument = {
  title: 'Support',
  intro: `Quick answers about ${LEGAL_APP_NAME}. Can't find yours? Email ${SUPPORT_EMAIL}.`,
  sections: [
    {
      heading: "I can't log in or I didn't get the confirmation email",
      paragraphs: [
        'Check your spam folder, and make sure you typed the same email you signed up with. The link works once and expires after 1 hour.',
        `Still stuck? Email ${SUPPORT_EMAIL} from the address you signed up with.`,
      ],
    },
    {
      heading: 'I forgot my password',
      paragraphs: [`The app has no self-service reset yet. Email ${SUPPORT_EMAIL} from the address you signed up with and we will send you a reset link.`],
    },
    {
      heading: 'How do I delete my account?',
      paragraphs: [
        'Open the account menu (the round button at the top right), then tap "Delete account" under "Sign out". You will see what gets deleted, and you confirm by typing DELETE. It is final: your quiz, matches and coaching data are removed, and any subscription is cancelled.',
      ],
    },
    {
      heading: 'How do I manage or cancel my subscription?',
      paragraphs: [
        'Open the account menu and tap "Manage subscription". You can cancel there at any time and keep access until the end of the period you paid for. If you subscribed through an app store, cancel in your store settings instead.',
      ],
    },
    {
      heading: 'I paid for a match but can\'t see it',
      paragraphs: [
        `Wait a few seconds and pull to refresh on the Compatibility tab. If it is still locked after a minute, email ${SUPPORT_EMAIL} with the date and the name of the match.`,
      ],
    },
    {
      heading: 'Who can see my answers and results?',
      paragraphs: [
        'Only you see your quiz answers and trait numbers. People you match with see written insights in general terms, your name and your animal aura. See the Privacy policy for the details, including how to ask for a copy of your data.',
      ],
    },
    {
      heading: 'How do I hide a match?',
      paragraphs: [
        'On the Compatibility tab, tap "⋯" on the match and choose "Hide match". The other person is not told, and you can show it again at the bottom of the list.',
      ],
    },
  ],
};
