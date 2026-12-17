import { JoiningTaskKind, JoiningType } from '#core/db/prisma'
import { emailSchema, idSchema, nameSchema } from '#shared/schemas/common.schema'
import { employeesSchemas } from '#modules/employees'
import { z } from 'zod'

// Input schemas of the joining tasks (2026-11-16): the list of task types HR keeps, and the tasks of new employees.

// the team's name on a task (the role's name when the task was made) - the filter of My tasks
const teamSchema = z.string().trim().min(1, 'Team is required').max(50)
const descriptionSchema = z.string().trim().max(1000)
// due this many days after the date of joining (0 = on the joining day)
const dueDaysSchema = z.number().int().min(0).max(365)
// only for these joining types; empty = every joining type
const joiningTypesSchema = z.array(z.enum(JoiningType)).max(3)
// a holder of the task's role (the team), by employee code (checked in the service)
const assigneeCodeSchema = employeesSchemas.employeeCodeSchema
// what marking the task done records (the user, 2026-12-17): nothing more, a unit of the asset stock, the work e-mail
const kindSchema = z.enum(JoiningTaskKind)
// ASSET: the asset category codes the unit may come from (checked in the service against the asset categories)
const categoryCodesSchema = z.array(z.string().trim().toUpperCase().min(1).max(30)).max(10)

export const listTaskTypesInput = z.object({ includeInactive: z.boolean().optional() }).optional()

export const createTaskTypeInput = z.object({
  name: nameSchema,
  // the team: a role that gives "Joining tasks: Edit" (the user, 2026-11-20)
  roleId: idSchema,
  description: descriptionSchema.nullish(),
  kind: kindSchema.default('GENERAL'),
  // compulsory for ASSET (at least one), refused for the other kinds
  assetCategoryCodes: categoryCodesSchema.default([]),
  dueDays: dueDaysSchema,
  joiningTypes: joiningTypesSchema.default([]),
  // the person it is given to by default - a holder of the role (HR can pick another at joining)
  defaultAssigneeCode: assigneeCodeSchema.nullish(),
})

// Only the fields sent change; `defaultAssigneeCode: null` removes the default person
export const updateTaskTypeInput = z.object({
  id: idSchema,
  name: nameSchema.optional(),
  roleId: idSchema.optional(),
  description: descriptionSchema.nullish(),
  // a new kind applies to the tasks made from then on; a kind other than ASSET drops the categories
  kind: kindSchema.optional(),
  assetCategoryCodes: categoryCodesSchema.optional(),
  dueDays: dueDaysSchema.optional(),
  joiningTypes: joiningTypesSchema.optional(),
  defaultAssigneeCode: assigneeCodeSchema.nullish(),
  isActive: z.boolean().optional(),
})

// The teams (roles with "Joining tasks: Edit") and their people; with `placement` (a new employee's company / plant /
// department): only the people whose data access on that role covers it
export const assigneesInput = z
  .object({ placement: z.object({ companyId: idSchema, plantId: idSchema, departmentId: idSchema.nullable() }).optional() })
  .optional()

// Who does each task of a new employee, picked by HR at joining (a task type left out: its default person)
export const taskAssigneesSchema = z.array(z.object({ taskTypeId: idSchema, assigneeCode: assigneeCodeSchema })).max(100)

// My tasks: the tasks given to me (MINE) or - Onboarding: View - every task (ALL); open ones (oldest due first) or, for
// DONE, the closed ones - done or not needed (the last closed first); a team; a name / employee code
export const listTasksInput = z.object({
  scope: z.enum(['MINE', 'ALL']).default('MINE'),
  status: z.enum(['OPEN', 'DONE']).default('OPEN'),
  team: teamSchema.optional(),
  search: z.string().trim().max(100).optional(),
})

export const employeeTasksInput = z.object({ employeeCode: employeesSchemas.employeeCodeSchema })

// Done. What else is needed follows the task's kind (the user, 2026-12-17): `assetId` - the unit of the stock handed over -
// for an ASSET task, `workEmail` for a WORK_EMAIL task; each refused on a task of another kind
export const completeTaskInput = z.object({
  id: idSchema,
  note: z.string().trim().max(500).nullish(),
  assetId: idSchema.optional(),
  workEmail: emailSchema.optional(),
})

// Closing an open task without doing it - the reason is compulsory
export const notNeededInput = z.object({ id: idSchema, reason: z.string().trim().min(3, 'Say why it is not needed').max(500) })

export const assignTaskInput = z.object({ id: idSchema, assigneeCode: assigneeCodeSchema })

export const taskIdInput = z.object({ id: idSchema })

export const exportTasksInput = listTasksInput.extend({ ids: z.array(idSchema).max(1000).optional() })
