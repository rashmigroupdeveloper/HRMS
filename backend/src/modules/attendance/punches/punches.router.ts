import { env } from '#core/config/env'
import { accessProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import { ORPCError } from '@orpc/server'
import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express'
import { timingSafeEqual, verify } from 'node:crypto'
import { addManualPunchesInput, mobilePunchInput, kentSwipeForm, linkUnmatchedInput, recalculatePunchesInput, uploadPunchesInput } from './punches.schema.js'
import * as punchesService from './punches.service.js'

// attendance.punches.* - the biometric machines' punches. Upload / link: Attendance setup: Edit; lists: Attendance setup: View.
export const punchesRouter = {
  mobile: selfServiceProcedure.input(mobilePunchInput).handler(({ input, context }) => punchesService.mobilePunch(input, context.user)),
  recalculate: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(recalculatePunchesInput)
    .handler(({ input, context }) => punchesService.recalculateUpload(input.uploadId, context.user)),
  preview: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(uploadPunchesInput)
    .handler(({ input, context }) => punchesService.previewPunches(input, context.user)),
  exportReview: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(uploadPunchesInput)
    .handler(({ input, context }) => punchesService.exportReview(input, context.user)),
  upload: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(uploadPunchesInput)
    .handler(({ input, context }) => punchesService.uploadPunches(input, context.user)),
  // for testing only - refused in production (2026-11-22)
  addManual: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(addManualPunchesInput)
    .handler(({ input, context }) => punchesService.addManualPunches(input, context.user)),
  uploads: accessProcedure('ATTENDANCE_SETUP', 'READ').handler(({ context }) => punchesService.listUploads(context.user)),
  unmatched: accessProcedure('ATTENDANCE_SETUP', 'READ').handler(({ context }) => punchesService.listUnmatched(context.user)),
  link: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(linkUnmatchedInput)
    .handler(({ input, context }) => punchesService.linkUnmatched(input, context.user)),
}

// Lambda uses the same wire format as greytHR, with credentials dedicated to this endpoint.
export const kentSwipePath = '/api/v2/attendance/asca/swipes'
export const kentWebhookPath = '/api/v2/attendance/kent/webhook'
export const kentPunchRouter = express.Router()

const handleSwipeBodyError: ErrorRequestHandler = (error, _req, res, _next) => {
  // Express can attach the body to parsing errors. Keep it out of logs and responses.
  const status = error.status === 413 || error.status === 415 ? error.status : 400
  res.status(status).json({ message: 'Cannot read swipe request body' })
}

async function replyToSwipeBatch(res: Response, ingest: () => ReturnType<typeof punchesService.ingestKentSwipes>) {
  try {
    res.json(await ingest())
  } catch (error) {
    if (error instanceof ORPCError && ['BAD_REQUEST', 'FORBIDDEN', 'CONFLICT', 'UNPROCESSABLE_CONTENT'].includes(error.code)) {
      res.status(error.status).json({ message: error.message })
    } else {
      // Database errors can include punch evidence. Report only that processing failed.
      console.error('Kent swipe batch processing failed')
      res.status(500).json({ message: 'Swipe processing failed. Retry the batch.' })
    }
  }
}

const requireSwipeForm: RequestHandler = (req, res, next) => {
  if (!env.KENT_SWIPE_API_ID || !env.KENT_SWIPE_PUBLIC_KEY_BASE64) {
    res.status(404).json({ message: 'Swipe API is disabled' })
  } else if (!req.is('application/x-www-form-urlencoded')) {
    res.status(415).json({ message: 'Send a URL-encoded swipe form' })
  } else {
    next()
  }
}

const receiveSwipes: RequestHandler = async (req, res) => {
  const form = kentSwipeForm.safeParse(req.body)
  if (!form.success) {
    res.status(400).json({ message: 'Expected id, swipes and a base64 signature' })
    return
  }
  const { id, swipes, sign } = form.data
  const key = env.KENT_SWIPE_PUBLIC_KEY_BASE64
  if (id !== env.KENT_SWIPE_API_ID || !key || !verify('RSA-SHA1', Buffer.from(swipes), key, Buffer.from(sign, 'base64'))) {
    res.status(401).json({ message: 'Invalid swipe credentials' })
    return
  }
  await replyToSwipeBatch(res, () => punchesService.ingestKentSwipes(swipes))
}

const requireKentWebhook: RequestHandler = (req, res, next) => {
  if (!env.KENT_WEBHOOK_SECRET) {
    res.status(404).json({ message: 'Kent webhook is disabled' })
    return
  }
  const token = Buffer.from(req.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/i)?.[1] ?? '')
  const expected = Buffer.from(env.KENT_WEBHOOK_SECRET)
  if (token.length !== expected.length || !timingSafeEqual(token, expected)) {
    res.status(401).json({ message: 'Invalid Kent webhook credentials' })
  } else if (!env.KENT_WEBHOOK_PROFILE) {
    res.status(503).json({ message: 'Kent webhook is awaiting field configuration' })
  } else if (!req.is('application/json')) {
    res.status(415).json({ message: 'Send a JSON array of Kent events' })
  } else {
    next()
  }
}

const receiveKentWebhook: RequestHandler = async (req, res) => {
  const profile = env.KENT_WEBHOOK_PROFILE
  if (!profile) {
    res.status(404).json({ message: 'Kent webhook is disabled' })
    return
  }
  await replyToSwipeBatch(res, () => punchesService.ingestKentWebhook(req.body, profile))
}

kentPunchRouter.post(
  [kentSwipePath, '/v2/attendance/asca/swipes'], requireSwipeForm,
  express.urlencoded({ extended: false, limit: '256kb', parameterLimit: 3, inflate: false }),
  handleSwipeBodyError, receiveSwipes,
)
kentPunchRouter.post(
  [kentWebhookPath, '/v2/attendance/kent/webhook'],
  requireKentWebhook, express.json({ limit: '256kb', inflate: false }),
  handleSwipeBodyError, receiveKentWebhook,
)
