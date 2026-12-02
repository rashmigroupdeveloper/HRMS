import type { Job } from '#core/jobs/scheduler'
import * as service from './probation-reviews.service.js'
export const probationReviewsJobs:Job[]=[{name:'probationReviews.applyDue',schedule:{dailyAt:'00:10'},run:()=>service.applyDue()},{name:'probationReviews.remind',schedule:{dailyAt:'08:00'},run:()=>service.remind()}]
