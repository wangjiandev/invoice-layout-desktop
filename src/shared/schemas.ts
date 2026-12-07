import { z } from 'zod';
import { normalizeMoney } from './finance';
import { categoryLabels, invoiceCategories, reimbursementStatuses } from './types';

export const pdfPathsSchema = z
  .array(z.string().min(1).max(4096))
  .min(1)
  .max(500)
  .refine((paths) => paths.every((path) => path.toLowerCase().endsWith('.pdf')), {
    message: '仅支持 PDF 文件',
  });

export const fileIdSchema = z.string().uuid();
export const generationIdSchema = z.string().uuid();
export const artifactKindSchema = z.enum(['bundle', 'standard', 'rail']);

export const layoutSettingsSchema = z.object({
  paperSize: z.literal('A4'),
  standardPerPage: z.literal(2),
  railPerPage: z.literal(8),
  marginMm: z.number().finite().min(0).max(20),
  showCutLines: z.boolean(),
  includeSummary: z.boolean(),
});

export const invoiceCategorySchema = z.enum(invoiceCategories);

export const maxCustomCategoryNameLength = 30;

export const customCategoryNameSchema = z
  .string()
  .transform((name) => name.normalize('NFKC').trim().replace(/ +/g, ' '))
  .pipe(
    z
      .string()
      .min(1, '请输入分类名称')
      .max(maxCustomCategoryNameLength, `分类名称最多 ${maxCustomCategoryNameLength} 个字符`)
      .regex(/^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/u, '分类名称须为单行可见文字'),
  )
  .refine(
    (name) =>
      !Object.values(categoryLabels).some((label) => label.toLowerCase() === name.toLowerCase()),
    '该名称已用于内置分类',
  );

export const generatedPdfInputSchema = z.object({
  kind: artifactKindSchema,
  bytes: z.instanceof(Uint8Array).refine((bytes) => bytes.byteLength <= 250 * 1024 * 1024, {
    message: '生成的 PDF 超过 250 MB',
  }),
  pageCount: z.number().int().positive().max(10_000),
});

export const generatedPdfInputsSchema = z
  .array(generatedPdfInputSchema)
  .min(1)
  .max(3)
  .refine((items) => new Set(items.map((item) => item.kind)).size === items.length, {
    message: '生成产物类型不能重复',
  });

export const reimbursementIdSchema = z.string().uuid();
export const reimbursementStatusSchema = z.enum(reimbursementStatuses);

const reimbursementItemSchema = z
  .object({
    fileName: z.string().min(1),
    pageIndex: z.number().int().nonnegative(),
    pageCount: z.number().int().positive(),
    categoryLabel: z.string().trim().min(1),
    amount: z
      .string()
      .trim()
      .refine((amount) => normalizeMoney(amount) !== null),
    layoutMode: z.enum(['standard_2up', 'rail_8up']),
  })
  .refine((item) => item.pageIndex < item.pageCount, { message: '票据页码超出范围' });

export const reimbursementInputSchema = z.object({
  id: reimbursementIdSchema,
  items: z.array(reimbursementItemSchema).min(1, '请先导入并确认票据'),
});
