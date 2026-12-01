import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function jsonReq<T>(
  urlPath: string,
  options: RequestInit = {},
  token?: string
): Promise<{ status: number; data: T }> {
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASE_URL}${urlPath}`, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data: data as T };
}

async function createTempPdf(filePath: string, textPages: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const stream = fs.createWriteStream(filePath);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.pipe(stream);
    textPages.forEach((content, idx) => {
      if (idx > 0) doc.addPage();
      doc.font('Helvetica').fontSize(11).text(content);
    });
    doc.end();
  });
}

async function runTests(): Promise<void> {
  console.log(`Running ResearchLens E2E functional tests against ${BASE_URL}...`);

  // 1. Health & Protected route check
  const health = await jsonReq<{ status: string }>('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  const unauth = await jsonReq<{ error: string }>('/api/dashboard');
  assert.equal(unauth.status, 401);

  // 2. Register User A & test validation
  const suffix = Date.now();
  const emailA = `researcher_a_${suffix}@test.edu`;
  const emailB = `researcher_b_${suffix}@test.edu`;

  const badReg = await jsonReq<{ error: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Bad User',
      email: 'not-an-email',
      password: '123',
      confirmPassword: '123',
    }),
  });
  assert.equal(badReg.status, 400);

  const regA = await jsonReq<{ user: { id: number; role: string }; token: string }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Dr. Alice Researcher',
        email: emailA,
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    }
  );
  assert.equal(regA.status, 201);
  assert.equal(regA.data.user.role, 'user');
  const tokenA = regA.data.token;

  // Duplicate email prevented
  const dupReg = await jsonReq<{ error: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Alice Dup',
      email: emailA,
      password: 'Password123',
      confirmPassword: 'Password123',
    }),
  });
  assert.equal(dupReg.status, 409);

  // Failed login & successful login
  const badLogin = await jsonReq<{ error: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: emailA, password: 'WrongPassword1' }),
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await jsonReq<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: emailA, password: 'Password123' }),
  });
  assert.equal(goodLogin.status, 200);
  const activeTokenA = goodLogin.data.token;

  // Register User B & verify RBAC isolation
  const regB = await jsonReq<{ user: { id: number; role: string }; token: string }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Bob Analyst',
        email: emailB,
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    }
  );
  assert.equal(regB.status, 201);
  assert.equal(regB.data.user.role, 'user');
  const tokenB = regB.data.token;

  const adminDenied = await jsonReq<{ error: string }>('/api/admin/overview', {}, tokenB);
  assert.equal(adminDenied.status, 403);

  // 3. Load 4 sample papers for User A
  const samplesRes = await jsonReq<{ loaded: Array<{ id: number; title: string; status: string }> }>(
    '/api/samples/load',
    { method: 'POST', body: JSON.stringify({}) },
    activeTokenA
  );
  assert.equal(samplesRes.status, 200);
  assert.equal(samplesRes.data.loaded.length, 4);
  const samplePaper1Id = samplesRes.data.loaded[0].id;
  const samplePaper2Id = samplesRes.data.loaded[1].id;

  // Inspect Paper 1 details, pages, and 18 characteristics
  const detailRes = await jsonReq<{
    paper: { id: number; page_count: number; extraction_status: string };
    pages: Array<{ page_number: number; cleaned_text: string }>;
    characteristics: Array<{
      id: number;
      field_key: string;
      extracted_value: string;
      page_number: number | null;
      verification_status: string;
      confidence_score: number;
    }>;
  }>(`/api/papers/${samplePaper1Id}`, {}, activeTokenA);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.paper.extraction_status, 'extracted');
  assert.ok(detailRes.data.pages.length >= 2);
  assert.equal(detailRes.data.characteristics.length, 18);
  assert.ok(typeof detailRes.data.characteristics[0].confidence_score === 'number');

  // Verify User B CANNOT access User A's paper (data isolation)
  const isoRes = await jsonReq<{ error: string }>(
    `/api/papers/${samplePaper1Id}`,
    {},
    tokenB
  );
  assert.equal(isoRes.status, 404);

  // 4. Upload invalid PDF, valid custom PDF, and image-only/empty PDF
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-test-'));
  const fakePdfPath = path.join(tmpDir, 'not_really.pdf');
  const validPdfPath = path.join(tmpDir, 'custom_study.pdf');
  const emptyPdfPath = path.join(tmpDir, 'scanned_empty.pdf');

  fs.writeFileSync(fakePdfPath, 'This is plain text pretending to be a PDF.');
  await createTempPdf(validPdfPath, [
    'Autonomous Evidence Grounding for Biomedical Reviews\n\nAbstract\nThe objective of this study is to verify extraction accuracy on 500 clinical trials.',
    '2. Methodology\nWe employed Random Forest and SciBERT evaluated using F1-score on the PubMed-500 dataset.\n\n3. Limitations\nA key limitation is the small sample size of 500 trials.',
  ]);
  await createTempPdf(emptyPdfPath, ['   ']);

  const uploadForm = new FormData();
  uploadForm.append(
    'files',
    new Blob([fs.readFileSync(fakePdfPath)], { type: 'application/pdf' }),
    'not_really.pdf'
  );
  uploadForm.append(
    'files',
    new Blob([fs.readFileSync(validPdfPath)], { type: 'application/pdf' }),
    'custom_study.pdf'
  );
  uploadForm.append(
    'files',
    new Blob([fs.readFileSync(emptyPdfPath)], { type: 'application/pdf' }),
    'scanned_empty.pdf'
  );

  const uploadRes = await jsonReq<{
    results: Array<{ filename: string; status: string; extractionStatus?: string; paperId?: number }>;
  }>('/api/papers/upload', { method: 'POST', body: uploadForm }, activeTokenA);
  assert.equal(uploadRes.status, 201);
  const fakeR = uploadRes.data.results.find((r) => r.filename === 'not_really.pdf');
  const validR = uploadRes.data.results.find((r) => r.filename === 'custom_study.pdf');
  const emptyR = uploadRes.data.results.find((r) => r.filename === 'scanned_empty.pdf');
  assert.equal(fakeR?.status, 'error');
  assert.equal(validR?.status, 'created');
  assert.equal(validR?.extractionStatus, 'extracted');
  assert.equal(emptyR?.extractionStatus, 'scanned_image_only');

  // Verify PDF streaming works
  const pdfStream = await fetch(`${BASE_URL}/api/papers/${validR!.paperId}/pdf`, {
    headers: { Authorization: `Bearer ${activeTokenA}` },
  });
  assert.equal(pdfStream.status, 200);
  assert.equal(pdfStream.headers.get('content-type'), 'application/pdf');

  // 5. Evidence manual verification update
  const firstChar = detailRes.data.characteristics[0];
  const verifyRes = await jsonReq<{ characteristic: { verification_status: string; manually_edited: number } }>(
    `/api/characteristics/${firstChar.id}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        extractedValue: firstChar.extracted_value,
        supportingEvidence: 'Verified verbatim sentence.',
        pageNumber: 1,
        sectionHeading: 'Abstract',
        verificationStatus: 'Verified',
      }),
    },
    activeTokenA
  );
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.data.characteristic.verification_status, 'Verified');
  assert.equal(verifyRes.data.characteristic.manually_edited, 1);

  // 6. Multi-paper comparison & research gap analysis
  const compRes = await jsonReq<{
    comparison: { id: number; result: { pairwiseSimilarities: unknown[]; rows: unknown[] } };
    gaps: Array<{ id: number; gap_type: string }>;
  }>(
    '/api/comparisons',
    {
      method: 'POST',
      body: JSON.stringify({
        title: 'E2E Automated Comparison',
        paperIds: [samplePaper1Id, samplePaper2Id, validR!.paperId!],
      }),
    },
    activeTokenA
  );
  assert.equal(compRes.status, 201);
  assert.ok(compRes.data.comparison.result.pairwiseSimilarities.length === 3);
  assert.ok(compRes.data.gaps.length >= 1);
  const compId = compRes.data.comparison.id;

  // 6b. Semantic Search via Gemini File Search
  const searchRes = await jsonReq<{
    query: string;
    answer: string;
    matches: Array<{ pageNumber: number | null; supportingText: string; confidenceScore: number }>;
  }>(
    '/api/papers/semantic-search',
    {
      method: 'POST',
      body: JSON.stringify({
        query: 'What datasets and proposed framework are investigated?',
        paperId: samplePaper1Id,
      }),
    },
    activeTokenA
  );
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.data.answer.length > 0);

  // 7. Visualizations API
  const vizRes = await jsonReq<{ totalPapers: number; characteristicCoverage: unknown[] }>(
    '/api/visualizations',
    {},
    activeTokenA
  );
  assert.equal(vizRes.status, 200);
  assert.ok(vizRes.data.totalPapers >= 5);
  assert.equal(vizRes.data.characteristicCoverage.length, 18);

  // 8. Report Generation in PDF, CSV, and XLSX
  for (const fmt of ['pdf', 'csv', 'xlsx'] as const) {
    const expRes = await jsonReq<{ report: { id: number; format: string } }>(
      '/api/reports/export',
      {
        method: 'POST',
        body: JSON.stringify({ comparisonId: compId, format: fmt }),
      },
      activeTokenA
    );
    assert.equal(expRes.status, 201);
    const dl = await fetch(`${BASE_URL}/api/reports/${expRes.data.report.id}/download`, {
      headers: { Authorization: `Bearer ${activeTokenA}` },
    });
    assert.equal(dl.status, 200);
    const buf = await dl.arrayBuffer();
    assert.ok(buf.byteLength > 200, `Exported ${fmt} file should not be empty`);
  }

  // 9. Evaluation Benchmark
  const evalRes = await jsonReq<{ evaluation: { metrics: { fieldExtractionF1: number } } }>(
    '/api/evaluation/run',
    {},
    activeTokenA
  );
  assert.equal(evalRes.status, 200);
  assert.ok(evalRes.data.evaluation.metrics.fieldExtractionF1 >= 70);

  // 10. Logout invalidates token
  const logoutRes = await jsonReq<{ ok: boolean }>(
    '/api/auth/logout',
    { method: 'POST' },
    activeTokenA
  );
  assert.equal(logoutRes.status, 200);
  const afterLogout = await jsonReq<{ error: string }>('/api/dashboard', {}, activeTokenA);
  assert.equal(afterLogout.status, 401);

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('ALL E2E FUNCTIONAL TESTS PASSED SUCCESSFULLY.');
}

runTests().catch((err) => {
  console.error('E2E test failed:', err);
  process.exit(1);
});
