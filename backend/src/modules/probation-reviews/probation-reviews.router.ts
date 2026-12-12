import { authedProcedure } from '#core/rpc/procedures'
import * as service from './probation-reviews.service.js'
import * as schema from './probation-reviews.schema.js'
export const probationReviewsRouter = {
 list:authedProcedure.input(schema.listInput).handler(({context,input})=>service.list(context.user,input)),
 export:authedProcedure.input(schema.listInput).handler(({context,input})=>service.exportReviews(context.user,input)),
 start:authedProcedure.input(schema.startInput).handler(({context,input})=>service.start(context.user,input.employeeCode)),
 get:authedProcedure.input(schema.getInput).handler(({context,input})=>service.get(context.user,input)),
 evaluate:authedProcedure.input(schema.evaluationInput).handler(({context,input})=>service.evaluate(context.user,input)),
 propose:authedProcedure.input(schema.proposalInput).handler(({context,input})=>service.propose(context.user,input)),
 retry:authedProcedure.input(schema.reviewInput).handler(({context,input})=>service.retry(context.user,input.id)),
 // the PF details of an approved move into probation (2026-12-13)
 recordPf:authedProcedure.input(schema.pfInput).handler(({context,input})=>service.recordPf(context.user,input)),
}
