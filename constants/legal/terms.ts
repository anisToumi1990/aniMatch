import {
  LEGAL_ADDRESS,
  LEGAL_APP_NAME,
  LEGAL_COMPANY,
  LEGAL_NIF,
  SUPPORT_EMAIL,
  type LegalDocument,
} from './index';
import { SHOW_COACHING_SUBSCRIPTION } from '../Config';

/** DRAFT for legal review (docs/legal-pages.md). Prices match lib/subscription.ts (SUBSCRIPTION_AMOUNTS). */
export const TERMS: LegalDocument = {
  title: 'Terms of use',
  intro: `These terms are the agreement between you and ${LEGAL_COMPANY} (NIF ${LEGAL_NIF}, ${LEGAL_ADDRESS}) for using ${LEGAL_APP_NAME}. By creating an account or using the app you accept them. If you don't agree, please don't use the app.`,
  sections: [
    {
      heading: 'Who can use it',
      paragraphs: [
        'You must be 18 or over. You must give true information, keep your sign-in details safe and tell us if you think someone else is using your account. One person, one account.',
      ],
    },
    {
      heading: 'What the app is',
      paragraphs: [
        `${LEGAL_APP_NAME} is a tool for self-reflection and for thinking about your relationships. A short quiz gives you an animal aura, and a model compares two people's traits to show how they may get on. Coaching plans suggest small daily actions.`,
        'It is not therapy, medical care, psychological diagnosis or professional advice of any kind, and it is not a substitute for any of them. The scores, auras and texts come from a simplified model. They are not facts about you or about another person, and they cannot predict how a relationship will go. Use them as a starting point for a conversation, not as a verdict. If you are struggling, please talk to a qualified professional.',
      ],
    },
    {
      heading: 'Your account and your content',
      paragraphs: [
        'You keep your rights to what you give us. You let us use your quiz answers and other data to run the app as described in the Privacy policy, including showing the people you match with the written insights described there.',
      ],
    },
    {
      heading: 'Paid features',
      bullets: [
        'Match details: €1.99, once per match, for you only. The other person pays separately for their own view. It unlocks the score, the area breakdown, the insights and the tips for that match.',
        ...(SHOW_COACHING_SUBSCRIPTION
          ? [
            'Coaching subscription: €6.99 per month or €69.99 per year. It unlocks every match and the coaching plans. Prices include any taxes shown at checkout.',
            'Free trial: new subscribers get a 7-day free trial, once per person. If you don\'t cancel before it ends, the subscription starts and your payment method is charged.',
            'Auto-renewal: the subscription renews at the end of each month or year until you cancel, at the price shown when you subscribed (we will tell you before any change).',
            'Cancel anytime: in the app, open the account menu and tap "Manage subscription". If you subscribed through an app store, cancel in your store settings. You keep access until the end of the period you paid for.',
          ]
          : ['Coaching: not available yet. If we add it later, we will tell you what it includes and what it costs before you pay, and update these terms.']),
        'Right of withdrawal: before you pay, we ask you to tick a box saying "I want access right away and I understand I lose my 14-day right of withdrawal once access starts." The 14-day right of withdrawal that EU consumers have for digital content ends once we start giving you access, if you have asked for that and accepted it. We keep a record of your agreement with your payment (the date and time, and the wording).',
        'Refunds: otherwise payments are not refunded, except where the law or the app store rules require it. If we get something wrong, such as a charge for a match you could not open, write to us and we will put it right.',
        'Payments are processed by Stripe (and by Apple or Google in the mobile apps). Their terms apply to the payment itself.',
      ],
    },
    {
      heading: 'Acceptable use',
      paragraphs: ['Please don\'t:'],
      bullets: [
        'invite or contact people who don\'t want to hear from you, or send spam;',
        'harass, threaten or pressure anyone, or use the app to control or hurt someone;',
        'break the law or someone else\'s rights;',
        'try to get into other people\'s accounts or data, or probe or overload our systems;',
        'copy, scrape or resell the app, its questions or its texts;',
        'use the app for decisions about hiring, firing, lending, housing or anything else with legal effect on a person.',
      ],
    },
    {
      heading: 'Ending your use',
      paragraphs: [
        'You can stop at any time and delete your account in the app (account menu → Delete account). Deleting it cancels your subscription without a refund for the current period and deletes your data, including your matches for the other person, as the Privacy policy explains.',
        'We can suspend or close an account that breaks these terms or the law. We will say why unless the law stops us.',
      ],
    },
    {
      heading: 'Availability and changes',
      paragraphs: [
        'We work to keep the app running but we cannot promise it will always be available or free of errors. We may change or remove features, and we may change these terms. If a change matters, we will tell you in the app or by email before it applies. If you keep using the app after that, you accept it.',
      ],
    },
    {
      heading: 'Liability',
      paragraphs: [
        `The app is provided "as is". To the extent the law allows, ${LEGAL_COMPANY} is not liable for indirect or consequential loss, or for decisions you make based on your aura, scores or coaching texts. Our total liability for anything related to the app is limited to the amount you paid us in the 12 months before the event. None of this limits liability that the law does not let us limit, such as for intent, gross negligence, or death or personal injury, or your rights as a consumer.`,
      ],
    },
    {
      heading: 'Law and disputes',
      paragraphs: [
        'These terms are governed by Spanish law. If you are a consumer, you keep the mandatory consumer protections of the country where you live, and you may bring a claim in the courts of your country of residence. Otherwise the courts of our registered city in Spain have jurisdiction. If you are a consumer and we cannot sort out a problem together, you may complain to your local consumer authority.',
      ],
    },
    {
      heading: 'Contact',
      paragraphs: [`${LEGAL_COMPANY}, ${LEGAL_ADDRESS}. Email: ${SUPPORT_EMAIL}.`],
    },
  ],
};
