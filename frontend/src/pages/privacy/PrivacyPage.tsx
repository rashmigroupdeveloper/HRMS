import { ShieldCheck } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

// Public privacy notice for the website and the RashmiOne Android app (Google Play needs a URL anyone can open).
// Keep the facts in step with frontend/public/privacy.html, which Play's crawler can read without JavaScript.
const UPDATED = '29 December 2026'

const sections: { title: string; paragraphs: string[] }[] = [
  {
    title: 'Who this notice covers',
    paragraphs: [
      'This notice explains how Rashmi Group uses personal data in RashmiOne, the group’s human-resource system. It covers the website at https://one.rashmimetaliks.com and the RashmiOne Android app (package com.rashmione.ess).',
      'RashmiOne is for employees, former employees with retained access, and candidates who open an offer or joining-form link. It is not a public social network and it is not directed at children.',
    ],
  },
  {
    title: 'What we collect',
    paragraphs: [
      'Employee records held for employment: identity and contact details, job and placement, attendance and leave, salary and tax declarations, bank and statutory numbers, uploaded documents, requests and approvals, and the actions recorded in the change history.',
      'Sign-in data: employee code or work e-mail, a password (stored only as a hash), session cookies, and the time and network address of sign-in and of a candidate’s online acceptance.',
      'Candidate data on the offer and joining pages: the details and documents the joining form asks for, a one-time code sent by e-mail, and the signature used to accept a letter. A photo of a signature is cleaned in the browser; the original photo is not sent.',
      'On the Android app, when you confirm a mobile punch, the phone’s location is read once to check that you are inside your assigned work site. If your company has put you on tracked duty, the app also records your route from Punch In to Punch Out. The app may also ask to show shift-end reminders, and it can keep today’s attendance summary on the phone for home-screen widgets.',
    ],
  },
  {
    title: 'Location',
    paragraphs: [
      'For most employees the app reads the location once, when you confirm a punch, and never in the background.',
      'The server checks the reading against the assigned site. It stores the punch time, direction, site, distance and accuracy. Outside tracked duty it does not store your GPS coordinates. It never takes a selfie.',
      'Tracked duty is different. If HR has switched it on for you, the app collects your location from Punch In to Punch Out, even when the app is closed or not in use, to record your duty route. The app tells you this before you start, and a notification or location sign shows while it records. It stops when you punch out, when you sign out, or 16 hours after Punch In.',
      'The route is stored as GPS points with their time and accuracy. It may be seen by HR staff whose access covers your attendance, your reporting managers and you. The points are deleted after 90 days.',
      'If you refuse location, you can still use the rest of the app. A mobile punch cannot be confirmed without it.',
    ],
  },
  {
    title: 'How we use the data',
    paragraphs: [
      'To run employment: attendance, leave, payroll, statutory deductions and deposits, letters, assets, exits, hiring and joining.',
      'To sign you in, keep your session, send the e-mails the process needs (login, password reset, offer, approvals, payslip links), and show each person only the records their role and data access allow.',
      'We do not sell personal data, and the app does not show ads.',
    ],
  },
  {
    title: 'Who can see it',
    paragraphs: [
      'You see your own record. Managers, HR and other roles see only what their access covers. Salary, identity numbers, documents and medical details stay behind their own access.',
      'We share data with group companies and with the providers that host the system, send e-mail, or receive statutory filings (for example PF, ESIC and income tax), only as needed for those jobs.',
      'Aadhaar, PAN, passport and bank account numbers are stored encrypted. Screens usually show only the last digits, except where a payslip or a statutory sheet needs the full number for an authorised viewer.',
    ],
  },
  {
    title: 'Cookies and what stays on the device',
    paragraphs: [
      'The website uses an httpOnly session cookie that JavaScript cannot read. Other websites cannot send it. The browser also remembers appearance, pinned pages and which announcements it has already shown.',
      'The Android app keeps the signed-in session, appearance choices, and, while widgets are in use, a small file of today’s summary. Signing out clears the widget file.',
      'Sample mode in the app stays on the phone. It does not write sample punches or sample decisions to the company records.',
    ],
  },
  {
    title: 'How long we keep it',
    paragraphs: [
      'Employment, payroll, tax and statutory records are kept for as long as the law and the company’s record rules require, including after you leave. Session cookies end when the session ends. Widget files are removed on sign-out. Tracked duty routes are deleted after 90 days.',
    ],
  },
  {
    title: 'Your choices',
    paragraphs: [
      'You can ask HR to see or correct your record, or to answer a privacy question. Some records cannot be deleted while the company must keep them for employment, tax or labour law.',
      'You can turn location or notification permission off in the phone’s settings. You can sign out of the app or the website at any time.',
    ],
  },
  {
    title: 'Changes',
    paragraphs: [
      `This notice was last updated on ${UPDATED}. A later version will be posted at the same addresses.`,
    ],
  },
  {
    title: 'Contact',
    paragraphs: [
      'For a privacy question about RashmiOne, contact HR at your Rashmi Group company. Candidates should use the HR contact named on their offer or joining e-mail.',
    ],
  },
]

export function PrivacyPage() {
  useEffect(() => {
    document.title = 'Privacy policy · RashmiOne'
  }, [])

  return (
    <div className="min-h-svh bg-background px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="relative grid size-9 place-items-center rounded-full bg-hero text-sm font-bold text-hero-foreground"
            >
              R
            </span>
            <span className="text-sm font-semibold">RashmiOne</span>
          </div>
          <Button variant="gold" size="lg" nativeButton={false} render={<Link to="/login" />}>
            Sign in
          </Button>
        </header>

        <article className="surface-card space-y-8 p-6 shadow-float sm:p-8">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Rashmi Group HR</p>
            <h1 className="page-title mt-1">Privacy policy</h1>
            <p className="mt-2 text-sm text-muted-foreground">Last updated {UPDATED}</p>
          </div>

          {sections.map((section) => (
            <section key={section.title} className="space-y-2">
              <h2 className="text-base font-medium">{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="text-sm leading-relaxed text-muted-foreground">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </article>

        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0" aria-hidden />
          This page is public. You do not need to sign in to read it.
        </p>
      </div>
    </div>
  )
}
