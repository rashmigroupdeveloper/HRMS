import { createBrowserRouter, Navigate } from 'react-router'
import { AppLayout } from '@/components/layout/AppLayout'
import { MovedToPortal, PortalHome, RequireAccess, RequireLogin, RequirePortal } from '@/components/RouteGuards'
import { RouteError } from '@/components/RouteError'
import { ChangePasswordPage } from '@/pages/auth/ChangePasswordPage'
import { LoginPage } from '@/pages/auth/LoginPage'
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage'
import { PrivacyPage } from '@/pages/privacy/PrivacyPage'
import { HomePage } from '@/pages/home/HomePage'
import { ManageHomePage } from '@/pages/home/ManageHomePage'
import { NotFoundPage } from '@/pages/not-found/NotFoundPage'

// Every page of the app is registered here.
//   /login        - public
//   /privacy      - public: the privacy notice for the website and the Android app (Google Play; 2026-12-29).
//                   The same text is also at /privacy.html, which needs no JavaScript.
//   /offer/:token - public: the candidate's own offer page (the secret link from the offer e-mail is the key)
//   /joining-form/:token   - public: the candidate's joining form after accepting (same secret link + a one-time code)
//   everything    - needs a logged-in employee (RequireLogin); with a temporary password -> /change-password first
//   /change-password       - any logged-in employee, in either portal
//   /                      - the home of this tab's portal
//
// Two portals (the user, 2026-11-25), each page under its own address; opened in the other portal -> the switch screen
// (RequirePortal). Everyone signs in to Employee self-service; picking a role in the account menu opens the role portal.
//   /ess/...      Employee self-service - no role active: one's own record and actions, one's team and HOD department
//     /ess                 - home
//     /ess/me              - the employee's own profile
//     /ess/attendance      - one's own attendance; /ess/team-attendance, /ess/attendance-reports - one's reporting tree
//                            and HOD department (nobody to see: an access explanation)
//     /ess/leave           - one's own leave; /ess/holidays - one's holiday list's holidays; /ess/team-leave - one's team's
//     /ess/pay-career      - one's own job and salary; ?view=payslips one's own payslips (payroll stage 6)
//     /ess/it-declaration  - what one claims against income tax, with details and proofs (2026-12-22)
//     /ess/employees       - the directory + org chart
//     /ess/my-department   - the employees whose HOD they are (none: an empty page)
//     /ess/approvals       - the same page as /manage/approvals (the user, 2026-12-09): steps named to them, their
//                            roles' steps (decided after switching to the role), every request they raised
//   /manage/...   the role portal - a role active; each page also needs its area (RequireAccess or in the page). Its
//                 lists show the role's records plus one's own team (the user, 2026-11-25)
//     /manage                      - home
//     /manage/employees            - Employees: View - HR's employee records and joiners & leavers (the directory and the
//                                    org chart are self-service's /ess/employees - the user, 2026-11-25)
//     /manage/employees/:code      - HR's view of a profile: Employees: View (one's own code goes to /ess/me)
//     /manage/onboarding, /manage/onboarding/:id, /manage/approved-vacancies - Onboarding: View (changing needs Onboarding: Edit)
//     /manage/joining-tasks        - Joining tasks or Onboarding view access - checked on the page
//     /manage/team-attendance, /manage/attendance-reports - Attendance: View (and one's team)
//     /manage/attendance-setup     - Attendance setup: View
//     /manage/team-leave           - Leave: View (and one's team)
//     /manage/payroll              - Payroll: View - whole-company monthly drafts; creation needs whole-company Edit
//     /manage/payroll/lock/:month  - an attendance month's review before locking ("2026-12"): everyone's month, each
//                                    day's two sessions (Payroll month lock: View for all companies; locking Edit - 2026-12-18)
//     /manage/payroll/:id          - one run: its people + salary copy and the month's inputs (Payroll: View; changes Edit;
//                                    salary figures also need Salary: View over the whole company)
//     /manage/payroll/statutory    - the statutory rates and slabs (Payroll: View; changes Payroll Edit for every company)
//                                    and opening tax figures (whole-company Payroll scope)
//     /manage/payroll/income-tax   - each person's tax regime and declaration of a tax year, the regime choice period
//                                    (Payroll: View over the whole company; the tax sheet also needs Salary: View;
//                                    payroll stage 7, the tax year). One's own: /ess/pay-career?view=tax, /ess/it-declaration
//     /manage/payroll/ctc-statements - the annual CTC statement letters, one employee or the whole company (Payroll +
//                                    Salary: View over the whole company; issuing needs Payroll Edit; B3)
//     /manage/salary-payments[/:id] - paying the approved runs: to pay & owed, batches, one batch (Payroll payments: View;
//                                    changes Edit - over the whole company; payroll stage 6 slice 2)
//     /manage/statutory-deposits[/:companyId/:month] - what the approved runs must deposit to PF, ESIC, professional tax
//                                    and LWF, one company's month (Statutory deposits: View; changes Edit - over the whole
//                                    company; payroll stage 6 slice 3)
//     /manage/pay-career           - raising job / salary changes, the change register
//     /manage/approvals            - the same page as /ess/approvals (2026-12-09)
//     /ess|manage/approvals/hiring/:requestId - one pending hiring review, every detail, for an active Super Admin /
//                                    verified Master Control to override (checked on the page and the server - 2026-12-19)
//     /manage/organization         - Organization: View, or HOD appointments: View (the Department heads tab only)
//     /manage/salaries             - everyone's current salary (Salary · Details: View, by legal placement) and the salary components
//                                    and structures (Salary · Setup: View; changes Edit for all companies - 2026-12-19)
//     /manage/letter-templates[/new|/:id] - Letter templates: View (changing needs Letter templates: Edit)
//     /manage/access               - Roles & access: View
//     /manage/approval-chains      - Approval chains: View
//     /manage/change-history       - Change history: View
//   The addresses from before (/leave, /onboarding/:id, /approvals... - also in e-mails already sent) go to the same page in
//   its portal (MovedToPortal); pages in both portals go to this tab's portal.
// errorElement on every top-level route: a page that fails to load or draw shows RouteError (a page left over from
// before a deploy reloads into the new version).
export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  { path: '/forgot-password', element: <ForgotPasswordPage />, errorElement: <RouteError /> },
  { path: '/privacy', element: <PrivacyPage />, errorElement: <RouteError /> },
  { path: '/offer/:token', errorElement: <RouteError />, lazy: async () => ({ Component: (await import('@/pages/offer-response/OfferResponsePage')).OfferResponsePage }) },
  { path: '/joining-form/:token', errorElement: <RouteError />, lazy: async () => ({ Component: (await import('@/pages/offer-response/JoiningFormPage')).JoiningFormPage }) },
  {
    element: <RequireLogin />,
    errorElement: <RouteError />,
    HydrateFallback: AppLayout,
    children: [
      { path: '/connect/ats', lazy: async () => ({ Component: (await import('@/pages/auth/AtsSignInPage')).AtsSignInPage }) },
      { path: '/former-employee', lazy: async () => ({ Component: (await import('@/pages/separations/FormerEmployeePage')).FormerEmployeePage }) },
      {
        path: '/',
        element: <AppLayout />,
        children: [
          { index: true, element: <PortalHome /> },
          { path: 'change-password', element: <ChangePasswordPage /> },
          {
            path: 'ess',
            element: <RequirePortal portal="ess" />,
            children: [
              { index: true, element: <HomePage /> },
              { path: 'master-control', lazy: async () => ({ Component: (await import('@/pages/master-control/MasterControlPage')).MasterControlPage }) },
              { path: 'exits', lazy: async () => ({ Component: (await import('@/pages/separations/MyResignationPage')).MyResignationPage }) },
              { path: 'assets', lazy: async () => ({ Component: (await import('@/pages/assets/OwnAssetsPage')).OwnAssetsPage }) },
              { path: 'announcements', lazy: async () => ({ Component: (await import('@/pages/announcements/AnnouncementsPage')).AnnouncementsPage }) },
              { path: 'probation-reviews', lazy: async () => ({ Component: (await import('@/pages/probation-reviews/ProbationReviewsPage')).ProbationReviewsPage }) },
              { path: 'overtime', lazy: async () => { const { WorkBenefitsPage } = await import('@/pages/work-benefits/WorkBenefitsPage'); return { Component: () => <WorkBenefitsPage kind="overtime" /> } } },
              { path: 'leave-encashments', lazy: async () => { const { WorkBenefitsPage } = await import('@/pages/work-benefits/WorkBenefitsPage'); return { Component: () => <WorkBenefitsPage kind="encashment" /> } } },
              { path: 'budget-approvals', lazy: async () => ({ Component: (await import('@/pages/travel-budgets/BudgetApprovalsPage')).BudgetApprovalsPage }) },
              { path: 'travel-budgets', lazy: async () => ({ Component: (await import('@/pages/travel-budgets/TravelBudgetsPage')).MyTravelBudgetsPage }) },
              // one's own loans and advances (payroll stage 7)
              { path: 'loans', lazy: async () => ({ Component: (await import('@/pages/loans/MyLoansPage')).MyLoansPage }) },
              { path: 'me', lazy: async () => ({ Component: (await import('@/pages/employees/MyProfilePage')).MyProfilePage }) },
              { path: 'attendance', lazy: async () => ({ Component: (await import('@/pages/attendance/MyAttendancePage')).MyAttendancePage }) },
              { path: 'regularizations', lazy: async () => ({ Component: (await import('@/pages/attendance/RegularizationsPage')).RegularizationsPage }) },
              { path: 'team-attendance', lazy: async () => ({ Component: (await import('@/pages/attendance/TeamAttendancePage')).TeamAttendancePage }) },
              { path: 'attendance-reports', lazy: async () => ({ Component: (await import('@/pages/attendance/AttendanceReportsPage')).AttendanceReportsPage }) },
              { path: 'leave', lazy: async () => ({ Component: (await import('@/pages/leave/LeavePage')).LeavePage }) },
              { path: 'holidays', lazy: async () => ({ Component: (await import('@/pages/leave/HolidaysPage')).HolidaysPage }) },
              { path: 'team-leave', lazy: async () => ({ Component: (await import('@/pages/leave/TeamLeavePage')).TeamLeavePage }) },
              { path: 'pay-career', lazy: async () => ({ Component: (await import('@/pages/pay-career/PayCareerPage')).PayCareerPage }) },
              // what one claims against income tax, with its details and proofs (the user, 2026-12-22)
              { path: 'it-declaration', lazy: async () => ({ Component: (await import('@/pages/pay-career/ItDeclarationPage')).ItDeclarationPage }) },
              { path: 'employees', lazy: async () => ({ Component: (await import('@/pages/employees/PeoplePage')).PeoplePage }) },
              { path: 'my-department', lazy: async () => ({ Component: (await import('@/pages/my-department/MyDepartmentPage')).MyDepartmentPage }) },
              { path: 'organisation-dashboard', lazy: async () => ({ Component: (await import('@/pages/organisation/OrganisationDashboardPage')).OrganisationDashboardPage }) },
              { path: 'approvals', lazy: async () => ({ Component: (await import('@/pages/approvals/ApprovalsPage')).ApprovalsPage }) },
              // a pending hiring review for a Super Admin / Master Control override, every detail on one screen (2026-12-19)
              { path: 'approvals/hiring/:requestId', lazy: async () => ({ Component: (await import('@/pages/approvals/HiringOverridePage')).HiringOverridePage }) },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
          {
            path: 'manage',
            element: <RequirePortal portal="manage" />,
            children: [
              { index: true, element: <ManageHomePage /> },
              { element: <RequireAccess area="EXIT_INTERVIEWS" />, children: [{ path: 'exit-feedback', lazy: async () => ({ Component: (await import('@/pages/separations/ExitFeedbackPage')).ExitFeedbackPage }) }] },
              { element: <RequireAccess area="ASSETS" />, children: [{ path: 'assets', lazy: async () => ({ Component: (await import('@/pages/assets/AssetsPage')).AssetsPage }) }] },
              { path: 'probation-reviews', lazy: async () => ({ Component: (await import('@/pages/probation-reviews/ProbationReviewsPage')).ProbationReviewsPage }) },
              { path: 'overtime', lazy: async () => { const { WorkBenefitsPage } = await import('@/pages/work-benefits/WorkBenefitsPage'); return { Component: () => <WorkBenefitsPage kind="overtime" /> } } },
              { path: 'leave-encashments', lazy: async () => { const { WorkBenefitsPage } = await import('@/pages/work-benefits/WorkBenefitsPage'); return { Component: () => <WorkBenefitsPage kind="encashment" /> } } },
              { element: <RequireAccess area="GUEST_HOUSE" />, children: [{ path: 'guest-house', lazy: async () => ({ Component: (await import('@/pages/guest-houses/GuestHouseChargesPage')).GuestHouseChargesPage }) }] },
              { element: <RequireAccess area="CANTEEN" />, children: [{ path: 'canteen', lazy: async () => ({ Component: (await import('@/pages/canteen/CanteenPage')).CanteenPage }) }] },
              { element: <RequireAccess area="ANNOUNCEMENTS" />, children: [{ path: 'announcements', lazy: async () => ({ Component: (await import('@/pages/announcements/ManageAnnouncementsPage')).ManageAnnouncementsPage }) }] },
              { path: 'budget-approvals', lazy: async () => ({ Component: (await import('@/pages/travel-budgets/BudgetApprovalsPage')).BudgetApprovalsPage }) },
              { element: <RequireAccess area="TRAVEL_BUDGETS" />, children: [{ path: 'travel-budgets', lazy: async () => ({ Component: (await import('@/pages/travel-budgets/TravelBudgetsPage')).ManageTravelBudgetsPage }) }] },
              // which kinds of e-mail are switched off, and the addresses that never get e-mail (the user, 2026-12-22)
              { element: <RequireAccess area="EMAIL_SETTINGS" />, children: [{ path: 'email-settings', lazy: async () => ({ Component: (await import('@/pages/mail-settings/MailSettingsPage')).MailSettingsPage }) }] },
              // loans and advances of the companies the role covers in full with Payroll (payroll stage 7)
              { element: <RequireAccess area="PAYROLL" />, children: [{ path: 'loans', lazy: async () => ({ Component: (await import('@/pages/loans/LoansPage')).LoansPage }) }] },
              { path: 'organisation-dashboard', lazy: async () => ({ Component: (await import('@/pages/organisation/OrganisationDashboardPage')).OrganisationDashboardPage }) },
              { path: 'master-control', lazy: async () => ({ Component: (await import('@/pages/master-control/MasterControlPage')).MasterControlPage }) },
              { element: <RequireAccess area="EXIT_MANAGEMENT" />, children: [{ path: 'exits', lazy: async () => ({ Component: (await import('@/pages/separations/ExitsPage')).ExitsPage }) }] },
              { element: <RequireAccess area={['PAYROLL', 'SALARY']} />, children: [{ path: 'payroll/plant-report', lazy: async () => ({ Component: (await import('@/pages/payroll/PlantReportPage')).PlantReportPage }) }, { path: 'payroll/ctc-statements', lazy: async () => ({ Component: (await import('@/pages/payroll/CtcStatementsPage')).CtcStatementsPage }) }] },
              { element: <RequireAccess area={['EMPLOYEES', 'SALARY']} />, children: [{ path: 'payroll/incentives', lazy: async () => ({ Component: (await import('@/pages/payroll/IncentivesReportPage')).IncentivesReportPage }) }] },
              // the Payroll page opens with Payroll or with the attendance month lock alone (Payroll month lock, 2026-12-17)
              { element: <RequireAccess area={['PAYROLL', 'PAYROLL_MONTH_LOCK']} />, children: [{ path: 'payroll', lazy: async () => ({ Component: (await import('@/pages/payroll/PayrollPage')).PayrollPage }) }] },
              // an attendance month's review before locking (the user, 2026-12-18) - Payroll month lock alone opens it
              { element: <RequireAccess area="PAYROLL_MONTH_LOCK" />, children: [{ path: 'payroll/lock/:month', lazy: async () => ({ Component: (await import('@/pages/payroll/MonthLockReviewPage')).MonthLockReviewPage }) }] },
              { element: <RequireAccess area="PAYROLL" />, children: [{ path: 'payroll/readiness', lazy: async () => ({ Component: (await import('@/pages/payroll/PayrollReadinessPage')).PayrollReadinessPage }) }, { path: 'payroll/statutory', lazy: async () => ({ Component: (await import('@/pages/payroll/StatutoryPage')).StatutoryPage }) }, { path: 'payroll/income-tax', lazy: async () => ({ Component: (await import('@/pages/payroll/IncomeTaxPage')).IncomeTaxPage }) }, { path: 'payroll/:id', lazy: async () => ({ Component: (await import('@/pages/payroll/PayrollRunPage')).PayrollRunPage }) }] },
              // people whose payroll is done outside HRMS (the user, 2026-12-31) - its own area, Payroll not needed
              { element: <RequireAccess area="PAYROLL_OUTSIDE" />, children: [{ path: 'payroll/outside', lazy: async () => ({ Component: (await import('@/pages/payroll/PaidOutsidePage')).PaidOutsidePage }) }] },
              { element: <RequireAccess area="PAYROLL_PAYMENTS" />, children: [{ path: 'salary-payments', lazy: async () => ({ Component: (await import('@/pages/payroll/PaymentsPage')).PaymentsPage }) }, { path: 'salary-payments/:id', lazy: async () => ({ Component: (await import('@/pages/payroll/PaymentBatchPage')).PaymentBatchPage }) }] },
              { element: <RequireAccess area="STATUTORY_DEPOSITS" />, children: [{ path: 'statutory-deposits', lazy: async () => ({ Component: (await import('@/pages/payroll/StatutoryDepositsPage')).StatutoryDepositsPage }) }, { path: 'statutory-deposits/:companyId/:month', lazy: async () => ({ Component: (await import('@/pages/payroll/DepositMonthPage')).DepositMonthPage }) }] },
              { path: 'employees', lazy: async () => ({ Component: (await import('@/pages/employees/PeoplePage')).PeoplePage }) },
              { path: 'employees/:employeeCode', lazy: async () => ({ Component: (await import('@/pages/employees/EmployeeProfilePage')).EmployeeProfilePage }) },
              { element: <RequireAccess area="EMPLOYEES" />, children: [{ path: 'layoffs', lazy: async () => ({ Component: (await import('@/pages/employees/LayoffsPage')).LayoffsPage }) }] },
              { path: 'joining-tasks', lazy: async () => ({ Component: (await import('@/pages/joining-tasks/JoiningTasksPage')).JoiningTasksPage }) },
              { path: 'team-attendance', lazy: async () => ({ Component: (await import('@/pages/attendance/TeamAttendancePage')).TeamAttendancePage }) },
              { path: 'attendance-reports', lazy: async () => ({ Component: (await import('@/pages/attendance/AttendanceReportsPage')).AttendanceReportsPage }) },
              { path: 'team-leave', lazy: async () => ({ Component: (await import('@/pages/leave/TeamLeavePage')).TeamLeavePage }) },
              { path: 'pay-career', lazy: async () => ({ Component: (await import('@/pages/pay-career/PayCareerPage')).PayCareerPage }) },
              { path: 'approvals', lazy: async () => ({ Component: (await import('@/pages/approvals/ApprovalsPage')).ApprovalsPage }) },
              // a pending hiring review for a Super Admin / Master Control override, every detail on one screen (2026-12-19)
              { path: 'approvals/hiring/:requestId', lazy: async () => ({ Component: (await import('@/pages/approvals/HiringOverridePage')).HiringOverridePage }) },
              {
                element: <RequireAccess area={['ORGANIZATION', 'HOD_APPOINTMENTS']} />,
                children: [{ path: 'organization', lazy: async () => ({ Component: (await import('@/pages/organization/OrganizationPage')).OrganizationPage }) }],
              },
              // everyone's salary and the salary setup (moved from Organization - the user, 2026-12-19)
              {
                element: <RequireAccess area={['SALARIES', 'SALARY_SETUP']} />,
                children: [{ path: 'salaries', lazy: async () => ({ Component: (await import('@/pages/salaries/SalariesPage')).SalariesPage }) }],
              },
              {
                element: <RequireAccess area="ONBOARDING" />,
                children: [
                  { path: 'approved-vacancies', lazy: async () => ({ Component: (await import('@/pages/onboarding/ApprovedPositionsPage')).ApprovedPositionsPage }) },
                  // its address before "Approved positions" was renamed "Approved vacancies" (the user, 2026-12-11)
                  { path: 'approved-positions', element: <Navigate to="/manage/approved-vacancies" replace /> },
                  { path: 'onboarding', lazy: async () => ({ Component: (await import('@/pages/onboarding/OnboardingPage')).OnboardingPage }) },
                  { path: 'onboarding/:id', lazy: async () => ({ Component: (await import('@/pages/onboarding/CandidatePage')).CandidatePage }) },
                ],
              },
              {
                element: <RequireAccess area="LETTER_TEMPLATES" />,
                children: [
                  { path: 'letter-templates', lazy: async () => ({ Component: (await import('@/pages/letter-templates/LetterTemplatesPage')).LetterTemplatesPage }) },
                  { path: 'letter-templates/new', lazy: async () => ({ Component: (await import('@/pages/letter-templates/LetterTemplatePage')).LetterTemplatePage }) },
                  { path: 'letter-templates/:id', lazy: async () => ({ Component: (await import('@/pages/letter-templates/LetterTemplatePage')).LetterTemplatePage }) },
                ],
              },
              {
                element: <RequireAccess area="ACCESS" />,
                children: [{ path: 'access', lazy: async () => ({ Component: (await import('@/pages/access/RolesPage')).RolesPage }) }],
              },
              {
                element: <RequireAccess area="APPROVAL_CHAINS" />,
                children: [{ path: 'approval-chains', lazy: async () => ({ Component: (await import('@/pages/approval-chains/ApprovalChainsPage')).ApprovalChainsPage }) }],
              },
              {
                element: <RequireAccess area="ATTENDANCE_SETUP" />,
                children: [{ path: 'attendance-setup', lazy: async () => ({ Component: (await import('@/pages/attendance/AttendanceSetupPage')).AttendanceSetupPage }) }],
              },
              {
                element: <RequireAccess area="CHANGE_HISTORY" />,
                children: [{ path: 'change-history', lazy: async () => ({ Component: (await import('@/pages/change-history/ChangeHistoryPage')).ChangeHistoryPage }) }],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
          // the addresses from before the two portals (2026-11-25)
          ...['me', 'attendance', 'leave', 'holidays', 'my-department'].map((path) => ({ path, element: <MovedToPortal portal="ess" /> })),
          ...['employees/:employeeCode', 'onboarding', 'onboarding/:id', 'joining-tasks', 'organization', 'letter-templates', 'letter-templates/new', 'letter-templates/:id', 'access', 'approval-chains', 'attendance-setup', 'change-history'].map((path) => ({
            path,
            element: <MovedToPortal portal="manage" />,
          })),
          ...['employees', 'team-attendance', 'attendance-reports', 'team-leave', 'pay-career', 'approvals'].map((path) => ({ path, element: <MovedToPortal /> })),
          // older names of Pay & career's sections (until 2026-11-21)
          { path: 'job-changes', element: <Navigate to="/manage/pay-career?view=register" replace /> },
          { path: 'jobs-salary', element: <Navigate to="/ess/pay-career" replace /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
