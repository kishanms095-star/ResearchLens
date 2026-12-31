import { z } from 'zod';

export const ExtractedCharacteristicZodSchema = z.object({
  fieldKey: z.string().min(1),
  extractedValue: z.string(),
  supportingEvidence: z.string(),
  pageNumber: z.number().int().min(0),
  sectionHeading: z.string(),
  verificationStatus: z.enum(['Supported', 'Needs Review', 'Not Found']),
  confidenceScore: z.number().min(0).max(1),
});

export const PaperExtractionZodSchema = z.object({
  metadata: z.object({
    title: z.string(),
    authors: z.string(),
    publicationYear: z.number().int().min(0),
    abstract: z.string(),
  }),
  characteristics: z.array(ExtractedCharacteristicZodSchema).min(1),
});

export const CommonLimitationZodSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  affectedPapers: z.array(z.string()),
  evidenceQuotes: z.array(z.string()),
});

export const ComparisonSynthesisZodSchema = z.object({
  executiveSummary: z.string().min(1),
  commonLimitations: z.array(CommonLimitationZodSchema).default([]),
  rowSyntheses: z.array(
    z.object({
      fieldKey: z.string().min(1),
      similarities: z.array(z.string()),
      differences: z.array(z.string()),
      conflictingFindings: z.array(z.string()),
    })
  ),
});

export const GapEvidenceZodSchema = z.object({
  paperId: z.number().int(),
  paperTitle: z.string().min(1),
  pageNumber: z.number().int().min(0),
  sectionHeading: z.string(),
  quote: z.string().min(1),
});

export const ResearchGapZodSchema = z.object({
  gapType: z.enum(['explicit', 'recurring_limitation', 'inferred', 'needs_literature_review']),
  title: z.string().min(1),
  description: z.string().min(1),
  supportingPapers: z.array(z.string()),
  requiresVerification: z.boolean(),
  confidenceScore: z.number().min(0).max(1),
  evidence: z.array(GapEvidenceZodSchema),
});

export const ResearchGapListZodSchema = z.array(ResearchGapZodSchema);

export const SemanticSearchMatchZodSchema = z.object({
  paperId: z.number().int().nullable(),
  paperTitle: z.string().min(1),
  pageNumber: z.number().int().nullable(),
  supportingText: z.string().min(1),
  confidenceScore: z.number().min(0).max(1),
});

export const SemanticSearchResultZodSchema = z.object({
  query: z.string().min(1),
  answer: z.string().min(1),
  storeName: z.string().min(1),
  matches: z.array(SemanticSearchMatchZodSchema),
});

export type PaperExtractionValidated = z.infer<typeof PaperExtractionZodSchema>;
export type ComparisonSynthesisValidated = z.infer<typeof ComparisonSynthesisZodSchema>;
export type ResearchGapListValidated = z.infer<typeof ResearchGapListZodSchema>;
export type SemanticSearchResultValidated = z.infer<typeof SemanticSearchResultZodSchema>;
