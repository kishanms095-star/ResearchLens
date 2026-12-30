export interface User {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: 'user' | 'admin';
  status: 'active' | 'disabled';
  created_at: string;
  last_login_at: string | null;
}

export interface LoginHistoryRecord {
  id: number;
  user_id: number;
  username: string | null;
  email: string;
  login_date: string;
  login_time: string;
  login_status: 'success' | 'failed';
  success: number;
  ip_address: string | null;
  failure_reason: string | null;
  created_at: string;
}

export interface AuthConfig {
  googleConfigured: boolean;
  smtpConfigured: boolean;
  adminClaim: {
    hasAdmin: boolean;
    requiresPasscode: boolean;
  };
}

export interface PaperRecord {
  id: number;
  user_id: number;
  filename: string;
  file_size: number;
  has_pdf?: boolean;
  is_sample: number;
  sample_source_url: string | null;
  sample_license: string | null;
  extraction_status: 'pending' | 'extracted' | 'scanned_image_only' | 'failed';
  extraction_error: string | null;
  page_count: number;
  title: string;
  authors: string | null;
  publication_year: number | null;
  abstract: string | null;
  domain: string | null;
  metadata_needs_review: number;
  file_search_doc_name?: string | null;
  file_search_status?: 'not_indexed' | 'indexing' | 'indexed' | 'failed';
  file_search_error?: string | null;
  created_at: string;
  updated_at: string;
  supported_count?: number;
  review_count?: number;
  missing_count?: number;
}

export interface PaperPageRecord {
  id: number;
  paper_id: number;
  page_number: number;
  raw_text: string;
  cleaned_text: string;
  char_count: number;
  word_count: number;
  has_text: number;
}

export interface CharacteristicRecord {
  id: number;
  paper_id: number;
  field_key: string;
  field_label: string;
  extracted_value: string;
  supporting_evidence: string | null;
  page_number: number | null;
  section_heading: string | null;
  extraction_method: 'section_rule' | 'semantic_tfidf' | 'gemini_ai' | 'manual_edit' | 'not_found';
  is_inferred: number;
  verification_status: 'Supported' | 'Needs Review' | 'Verified' | 'Not Found';
  confidence_score: number;
  manually_edited: number;
  updated_at: string;
}

export interface ComparisonCell {
  paperId: number;
  paperTitle: string;
  extractedValue: string;
  supportingEvidence: string;
  pageNumber: number | null;
  sectionHeading: string | null;
  extractionMethod: string;
  isInferred: boolean;
  verificationStatus: string;
  confidenceScore?: number;
  isMissing: boolean;
}

export interface ComparisonRow {
  fieldKey: string;
  fieldLabel: string;
  cells: ComparisonCell[];
  similarities: string[];
  differences: string[];
  missingPapers: string[];
  conflictingFindings: string[];
  fieldSimilarityScore: number | null;
}

export interface PairwiseSimilarity {
  paperAId: number;
  paperATitle: string;
  paperBId: number;
  paperBTitle: string;
  cosineSimilarityPercent: number;
  sharedKeyTerms: string[];
}

export interface CommonLimitationCluster {
  title: string;
  description: string;
  affectedPapers: string[];
  evidenceQuotes: string[];
}

export interface ComparisonResult {
  similarityExplanation: string;
  pairwiseSimilarities: PairwiseSimilarity[];
  commonLimitations?: CommonLimitationCluster[];
  rows: ComparisonRow[];
  summary: {
    totalSelectedFields: number;
    fieldsWithSharedThemes: number;
    fieldsWithDifferences: number;
    fieldsWithMissingData: number;
    potentialConflictsCount: number;
  };
}

export interface GapRecord {
  id: number;
  comparison_id: number;
  gap_type: 'explicit' | 'recurring_limitation' | 'inferred' | 'needs_literature_review';
  title: string;
  description: string;
  supporting_papers_json: string;
  evidence_json: string;
  requires_verification: number;
  confidence_score?: number;
  verified_by_user: number;
  created_at: string;
}

export interface SemanticSearchMatch {
  paperId: number | null;
  paperTitle: string;
  pageNumber: number | null;
  supportingText: string;
  confidenceScore: number;
}

export interface SemanticSearchResult {
  query: string;
  answer: string;
  storeName: string;
  matches: SemanticSearchMatch[];
}

export interface ComparisonSession {
  id: number;
  title: string;
  paperIds: number[];
  selectedFields: string[];
  result: ComparisonResult;
  similarityExplanation?: string;
  created_at: string;
}

export interface GeneratedReport {
  id: number;
  user_id: number;
  comparison_id: number;
  title: string;
  format: 'pdf' | 'csv' | 'xlsx';
  created_at: string;
}

export interface VisualizationData {
  totalPapers: number;
  characteristicCoverage: Array<{
    label: string;
    supported: number;
    needsReview: number;
    notFound: number;
  }>;
  timeline: Array<{ year: number; count: number }>;
  algorithmUsage: Array<{ name: string; count: number }>;
  metricUsage: Array<{ name: string; count: number }>;
  methodologyDistribution: Array<{ name: string; count: number }>;
  commonLimitations: Array<{ name: string; count: number }>;
  latestComparisonTitle: string | null;
  latestSimilarities: Array<{ pairLabel: string; similarity: number }>;
}

export type AppView =
  | 'landing'
  | 'login'
  | 'register'
  | 'forgot'
  | 'dashboard'
  | 'upload'
  | 'library'
  | 'paper-detail'
  | 'compare'
  | 'gaps'
  | 'visualizations'
  | 'reports'
  | 'evaluation'
  | 'settings'
  | 'admin';
