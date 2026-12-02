// Public API of the loans module (payroll stage 7, 2026-12-02). Other modules import only from here ('#modules/loans').
// (Loading it registers the loan approvals with the approval service.)
export { loansRouter } from './loans.router.js'
// for payroll: what a pay run does about its people's loans, and the ledger when a run is approved
export * as loansService from './loans.service.js'
