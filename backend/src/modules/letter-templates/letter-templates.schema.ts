import { JoiningType, LetterKind } from '#core/db/prisma'
import { letterFontSize, LETTER_FONTS, type LetterNode } from '#core/pdf/letter-pdf'
import { idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

const templateNameSchema = z.string().trim().min(1, 'Name is required').max(100)

// The letter as the editor saves it (TipTap JSON): only the nodes and marks the letter writer knows
// (core/pdf/letter-pdf.ts); anything else is refused. Extra keys TipTap adds are dropped.
const NODE_TYPES = [
  'doc',
  'paragraph',
  'text',
  'hardBreak',
  'orderedList',
  'bulletList',
  'listItem',
  'splitLine',
  'pageBreak',
  'field',
  'letterBlock',
] as const

const letterNodeSchema: z.ZodType<LetterNode> = z.lazy(() =>
  z.object({
    type: z.enum(NODE_TYPES),
    attrs: z.record(z.string(), z.unknown()).nullable().optional(),
    content: z.array(letterNodeSchema).max(5000).optional(),
    text: z.string().max(20_000).optional(),
    marks: z
      .array(
        z.object({
          type: z.enum(['bold', 'italic', 'underline', 'textStyle']),
          // textStyle: the font and size of the text (empty = the default Roboto 10 pt)
          attrs: z
            .object({
              fontFamily: z
                .enum(Object.keys(LETTER_FONTS) as [keyof typeof LETTER_FONTS])
                .nullable()
                .optional(),
              fontSize: z
                .string()
                .refine((size) => letterFontSize(size) !== undefined, 'Font size: 1 - 400 pt, at most one decimal (e.g. 10.7pt)')
                .nullable()
                .optional(),
            })
            .nullable()
            .optional(),
        }),
      )
      .max(4)
      .optional(),
  }),
)

const letterDocumentSchema = letterNodeSchema.refine(
  (doc) => doc.type === 'doc' && (doc.content ?? []).some((n) => (n.content ?? []).length > 0 || n.type === 'letterBlock'),
  'The letter text is empty',
)

export const templateIdInput = z.object({ id: idSchema })

// The three letterhead images of a template
// FULL_PAGE: a full-page A4 letterhead drawn behind every page (2026-12-22)
export const TEMPLATE_IMAGE_PARTS = ['HEADER', 'FOOTER', 'SIGNATURE', 'FULL_PAGE'] as const

const MAX_IMAGE_BYTES = 2 * 1024 * 1024

export const templateImageInput = z.object({ id: idSchema, part: z.enum(TEMPLATE_IMAGE_PARTS) })

// Letterhead images already uploaded, picked by id (e.g. for a new template); each must be of its part
export const templateImageIdsSchema = z.object({ header: idSchema.optional(), footer: idSchema.optional(), signature: idSchema.optional(), background: idSchema.optional() })

// Where a header / footer image sits on the page (the user, 2026-12-23): its top-left corner and width in points from
// the page's top-left corner (A4 = 595.28 x 841.89); the height follows the image. null = the standard place. Whether it
// fits the page with its image is checked in the service (placementProblem, core/pdf/letter-pdf.ts).
const pagePoint = z.number().min(0).max(842)
export const imagePlacementSchema = z.object({ x: pagePoint, y: pagePoint, width: z.number().min(1).max(596) })
const placementInputs = { headerPlacement: imagePlacementSchema.nullable().optional(), footerPlacement: imagePlacementSchema.nullable().optional() }

// One uploaded letterhead image (a thumbnail when picking, or the template page)
export const letterheadImageInput = z.object({ imageId: idSchema })

// The uploaded images of one part, to pick from
export const listLetterheadImagesInput = z.object({ part: z.enum(TEMPLATE_IMAGE_PARTS) })

// Select a retained image, or null to remove the override (HEADER then uses company default branding).
export const setTemplateImageInput = templateImageInput.extend({ imageId: idSchema.nullable() })

// PNG or JPEG - checked from the file's content in the service
export const uploadTemplateImageInput = templateImageInput.extend({
  file: z.file().min(1, 'The file is empty').max(MAX_IMAGE_BYTES, 'The image must be 2 MB or smaller'),
})

export const createTemplateInput = z.object({
  kind: z.enum(LetterKind),
  // none = for every joining type without a template of its own
  joiningType: z.enum(JoiningType).optional(),
  companyId: idSchema.nullable().optional(),
  name: templateNameSchema,
  body: letterDocumentSchema,
  // letterhead images picked from the ones already uploaded (more can be uploaded once it is created)
  imageIds: templateImageIdsSchema.optional(),
  // where the picked header / footer image sits (left out or null = the standard place)
  ...placementInputs,
})

// Only the fields sent change; `joiningType: null` makes it the template for every joining type
export const updateTemplateInput = z.object({
  id: idSchema,
  joiningType: z.enum(JoiningType).nullable().optional(),
  companyId: idSchema.nullable().optional(),
  name: templateNameSchema.optional(),
  body: letterDocumentSchema.optional(),
  isActive: z.boolean().optional(),
  // where the header / footer image sits: left out = as it is, null = back to the standard place
  ...placementInputs,
})

// A PDF of the given (possibly unsaved) letter filled with example values; with the letterhead of template `id` if
// given (the template being edited)
export const previewTemplateInput = z.object({
  companyId: idSchema.nullable().optional(),
  kind: z.enum(LetterKind),
  body: letterDocumentSchema,
  id: idSchema.optional(),
  // a template not created yet: the letterhead images picked for it
  imageIds: templateImageIdsSchema.optional(),
  // the (possibly unsaved) place of the header / footer image: left out = the saved template's own, null = the standard place
  ...placementInputs,
})
