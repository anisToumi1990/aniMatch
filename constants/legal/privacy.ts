import {
  LEGAL_ADDRESS,
  LEGAL_APP_NAME,
  LEGAL_COMPANY,
  LEGAL_NIF,
  SUPPORT_EMAIL,
  type LegalDocument,
} from './index';

/** DRAFT for legal review (docs/legal-pages.md). */
export const PRIVACY: LegalDocument = {
  title: 'Privacy policy',
  intro: `This policy explains what ${LEGAL_APP_NAME} does with your personal data. We try to keep it short and plain. If something is unclear, write to ${SUPPORT_EMAIL}.`,
  sections: [
    {
      heading: 'Who is responsible',
      paragraphs: [
        `${LEGAL_COMPANY}, NIF ${LEGAL_NIF}, ${LEGAL_ADDRESS}, is the controller of your data. Contact: ${SUPPORT_EMAIL}.`,
      ],
    },
    {
      heading: 'Who can use the app',
      paragraphs: [
        `${LEGAL_APP_NAME} is for people aged 18 or over. We don't knowingly collect data from anyone under 18. If you think a minor has an account, tell us and we'll delete it.`,
      ],
    },
    {
      heading: 'What we collect',
      bullets: [
        'Account data: your email address, your name (if you give one) and your sign-in details. If you sign in with Google or Apple, we get your email and name from them.',
        'Quiz data: your answers to the quiz and the trait scores worked out from them. This describes your personality, so we treat it with extra care. A quiz taken without an account stays on your device until you sign up.',
        'Matches and compatibility: the people you invite or who invite you, the relationship type you choose (Lover, Business Partner, Family), and the compatibility results for each pair.',
        'Coaching activity: the plans you start, the daily actions you mark as done or skipped, and your weekly check-in ratings.',
        'Invites and notifications: the invite links you share, the email addresses you type in when you invite someone, and the notifications we create for you (for example "Your match is ready").',
        'Payment status: whether you unlocked a match or have a subscription, its dates and its status. Your card details are handled only by Stripe (and later by Apple or Google for in-app purchases). We never see or store them.',
        'Technical data: basic logs your device and our providers produce when you use the app (for example IP address and browser type), used to keep the service running and secure.',
      ],
    },
    {
      heading: 'Why we use it, and our legal basis',
      bullets: [
        'To create your account, run the quiz, give you your result and show your matches. Basis: performing our contract with you (Art. 6.1.b GDPR).',
        'To calculate compatibility, write your insights and run coaching plans. Basis: performing our contract with you. Because quiz answers describe your personality, we only use them for these features and never for ads or profiling for third parties.',
        'To take payments and manage subscriptions. Basis: contract, and legal duties such as tax and accounting (Art. 6.1.c).',
        'To send emails that the service needs: sign-up confirmation, password reset, receipts and account notices. Basis: contract and our legitimate interest in running the service (Art. 6.1.f).',
        'To send one invite email, at a user\'s request, to a person with no account, and to stop misuse and repeat emails. Basis: our legitimate interest and that of the user who invites them, in the invite reaching the person (Art. 6.1.f).',
        'To keep the service safe, prevent abuse and fix bugs. Basis: our legitimate interest.',
        'To answer your messages. Basis: our legitimate interest and, where you ask for something, the contract.',
      ],
      paragraphs: [
        'We do not sell your data and we do not show ads. We do not use your data for decisions that have legal effects on you.',
      ],
    },
    {
      heading: 'What the people you match with can see',
      paragraphs: [
        'When you and another person are matched, the app shows each of you a compatibility result for the pair. It is worked out from both of your quiz results.',
        'The other person never sees your quiz answers or your trait numbers. They do see short written insights that describe, in general terms, how you tend to be (for example that you like planning ahead), plus your name and your animal aura. Daily tips about a match are written about the other person in the same general way.',
        'You can hide a match for yourself at any time. The other person is not told.',
      ],
    },
    {
      heading: 'Automated profiling',
      paragraphs: [
        'Your animal aura, your trait scores, the compatibility scores and the written insights, tips and coaching suggestions are automated profiling: a program works them out from your quiz answers (and, for compatibility, from the other person\'s answers too). We tell you this plainly because the GDPR asks us to.',
        'This profiling has no legal or similarly significant effect on you. It does not decide whether you get a job, credit, housing, insurance or any service. It is not used for advertising and no third party gets it for their own purposes. Only our processors listed below handle it, to run the app. The results are a simplified model, not a fact about you.',
        'You can delete your quiz results and everything worked out from them at any time by deleting your account. You can also ask us to explain how a result was reached, or to object to it, at the email below.',
      ],
    },
    {
      heading: 'People you invite who don\'t have an account',
      paragraphs: [
        'When you invite someone by typing in their email address and they have no account, we store that address and send them one email. The email names you (by first name, or the part of your email before the "@" if you gave no name) and has an invite link. It says why they got it and has a link to stop these emails. We also show you the link, so you can send it to them yourself. We use the address only to deliver the invite and to track whether it was accepted (so you and they can see its status). We don\'t use it for anything else, and we don\'t send the person marketing.',
        'To prevent misuse, each user can send only a limited number of invite emails a day, we send a limited number in total each day, and we send at most one invite email to the same address every 90 days. To check this we keep a scrambled (hashed) form of the address, not the address itself. Anyone who receives an invite email can use its link to stop these emails. We then keep the scrambled form of that address with no end date, so that we never email it again.',
        'If the invite is not accepted within 30 days, we delete the invite and the email address automatically. The person can also ask us to delete it sooner by writing to the email below. If they create an account and accept, the address becomes their account email and the rest of this policy applies to them.',
        'Please only invite people you know and who would expect to hear from you. Invites by link store no email address.',
      ],
    },
    {
      heading: 'Who processes your data',
      paragraphs: [
        'We use these providers to run the app. Most of them are processors that act on our instructions, and each one only gets the data it needs for its job. Google and Apple, when you choose to sign in with them, also act under their own privacy policies.',
      ],
      bullets: [
        'Supabase: database, sign-in and server functions.',
        'Stripe: payments and subscriptions (Checkout and customer portal).',
        'Resend: sending our emails, including the sign-up confirmation, password reset and sign-in emails (sent through Supabase), the invite emails, and the confirmation after you delete your account.',
        'Google and Apple: if you choose "Sign in with Google" or "Sign in with Apple", they confirm who you are and send us your email and name. Apple may give us a private relay address instead of your real email.',
        'Google (Firebase Hosting): serving the web app.',
        'Later, when the mobile apps launch: Apple and Google (in-app purchases), RevenueCat (subscription management) and Expo (push notifications). We will update this page before that happens.',
      ],
    },
    {
      heading: 'Transfers outside the EU',
      paragraphs: [
        'Some providers are based in, or can access data from, countries outside the European Economic Area, such as the United States. Where that happens we rely on the European Commission adequacy decision for the EU-US Data Privacy Framework, or on Standard Contractual Clauses, as set out in each provider\'s terms.',
      ],
    },
    {
      heading: 'How long we keep it',
      bullets: [
        'Account, quiz, matches, coaching and notification data: until you delete your account. Deleting it removes this data right away.',
        'Email addresses of invited people without an account: deleted with the invite if it is not accepted within 30 days (see above).',
        'The scrambled (hashed) form of an address we sent an invite email to, used to stop repeat emails: deleted after 90 days. If the person stopped these emails, their scrambled address is kept with no end date so that we can keep honouring that choice.',
        'Your agreement to immediate access and loss of the withdrawal right when you pay (the date and time, and what you agreed to): kept with your payment record, and deleted with your account.',
        'A match involves two people. When one person deletes their account, the matches with that person are deleted for the other person too, and the other person is told that you are no longer on the app.',
        'Payment and invoice records: kept by us and by Stripe for as long as tax and accounting law requires.',
        'Support emails: kept while we help you and for a reasonable time after, then deleted.',
        'A quiz taken without an account is kept on your device only, and expires after 7 days.',
      ],
    },
    {
      heading: 'Your rights',
      paragraphs: [
        'Under the GDPR you can ask us to give you access to your data, correct it, delete it, limit or object to how we use it, and give you a copy you can move elsewhere.',
      ],
      bullets: [
        'Delete: open the account menu in the app and tap "Delete account". It is final.',
        `Access, correct, export or anything else: email ${SUPPORT_EMAIL}. We will answer within one month. We may ask you to confirm it is you.`,
        'Complain: you can complain to the Spanish data protection authority, the AEPD (www.aepd.es), or to the authority in your own country. We would appreciate the chance to fix it first.',
      ],
    },
    {
      heading: 'Cookies and local storage',
      paragraphs: [
        'We only use what the app needs to work: your sign-in session, a quiz result you have not saved yet, a pending invite link, and small settings such as a dismissed banner. We do not use advertising or analytics cookies. Because these are essential, we do not ask for consent.',
        'When you pay, Stripe\'s own page may set cookies under Stripe\'s policy.',
      ],
    },
    {
      heading: 'Security',
      paragraphs: [
        'Data is sent over encrypted connections and access to the database is restricted by rules that let each person see only their own data. No system is perfectly secure. If a breach puts your rights at risk, we will tell you and the authorities as the law requires.',
      ],
    },
    {
      heading: 'Changes to this policy',
      paragraphs: [
        'If we change this policy in a way that matters, we will update the date at the top and tell you in the app or by email.',
      ],
    },
    {
      heading: 'Contact',
      paragraphs: [`${LEGAL_COMPANY}, ${LEGAL_ADDRESS}. Email: ${SUPPORT_EMAIL}.`],
    },
  ],
};
