import type { protos as aiplatformProtos } from '@google-cloud/aiplatform';
import type { protos as documentAiProtos } from '@google-cloud/documentai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentAIDocument } from './google-provider.js';
import { GoogleProvider } from './google-provider.js';

type ProcessDocumentTuple = [
  documentAiProtos.google.cloud.documentai.v1.IProcessResponse,
  documentAiProtos.google.cloud.documentai.v1.IProcessRequest | undefined,
  object | undefined,
];
type GetProcessorTuple = [
  documentAiProtos.google.cloud.documentai.v1.IProcessor,
  documentAiProtos.google.cloud.documentai.v1.IGetProcessorRequest | undefined,
  object | undefined,
];
type PredictTuple = [
  aiplatformProtos.google.cloud.aiplatform.v1.IPredictResponse,
  aiplatformProtos.google.cloud.aiplatform.v1.IPredictRequest | undefined,
  object | undefined,
];

class TestGoogleProvider extends GoogleProvider {
  public override formatAsMarkdown(document: DocumentAIDocument) {
    return super.formatAsMarkdown(document);
  }

  public override extractTablesFromDocument(document: DocumentAIDocument) {
    return super.extractTablesFromDocument(document);
  }

  public override tableToMarkdown(table: { headers: string[]; rows: string[][] }) {
    return super.tableToMarkdown(table);
  }

  public override extractFieldsFromDocument(
    document: DocumentAIDocument,
    schema: Record<string, string>,
  ) {
    return super.extractFieldsFromDocument(document, schema);
  }

  public override convertType(value: string, type: string) {
    return super.convertType(value, type);
  }

  public override getDescribePrompt(detailLevel: string) {
    return super.getDescribePrompt(detailLevel);
  }

  public override isNonRetryableError(error: Error) {
    return super.isNonRetryableError(error);
  }
}

const mockProcessDocument = vi.hoisted(() =>
  vi
    .fn<
      (
        request: documentAiProtos.google.cloud.documentai.v1.IProcessRequest,
      ) => Promise<ProcessDocumentTuple>
    >()
    .mockResolvedValue([
      {
        document: {
          text: 'Extracted text from document',
          pages: [
            {
              paragraphs: [{ layout: { textAnchor: { content: 'Hello World' } } }],
              tables: [
                {
                  headerRows: [
                    {
                      cells: [
                        { layout: { textAnchor: { content: 'Name' } } },
                        { layout: { textAnchor: { content: 'Age' } } },
                      ],
                    },
                  ],
                  bodyRows: [
                    {
                      cells: [
                        { layout: { textAnchor: { content: 'Alice' } } },
                        { layout: { textAnchor: { content: '30' } } },
                      ],
                    },
                  ],
                },
              ],
              formFields: [
                {
                  fieldName: { textAnchor: { content: 'name' } },
                  fieldValue: { textAnchor: { content: 'John Doe' } },
                },
              ],
            },
          ],
        },
      },
      undefined,
      undefined,
    ]),
);

const mockGetProcessor = vi.hoisted(() =>
  vi
    .fn<
      (
        request: documentAiProtos.google.cloud.documentai.v1.IGetProcessorRequest,
      ) => Promise<GetProcessorTuple>
    >()
    .mockResolvedValue([{}, undefined, undefined]),
);
const mockPredict = vi.hoisted(() =>
  vi
    .fn<
      (
        request: aiplatformProtos.google.cloud.aiplatform.v1.IPredictRequest,
      ) => Promise<PredictTuple>
    >()
    .mockResolvedValue([
      {
        predictions: [
          {
            structValue: {
              fields: {
                content: { stringValue: 'A beautiful sunset over mountains' },
              },
            },
          },
        ],
      },
      undefined,
      undefined,
    ]),
);

vi.mock('@google-cloud/documentai', () => {
  return {
    DocumentProcessorServiceClient: class MockDocumentProcessorServiceClient {
      processDocument = mockProcessDocument;
      getProcessor = mockGetProcessor;
    },
  };
});

vi.mock('@google-cloud/aiplatform', () => {
  return {
    PredictionServiceClient: class MockPredictionServiceClient {
      predict = mockPredict;
    },
  };
});

describe('GoogleProvider', () => {
  let provider: TestGoogleProvider;

  beforeEach(() => {
    vi.clearAllMocks();
    provider = new TestGoogleProvider({
      projectId: 'test-project',
      location: 'us',
      documentAiProcessorId: 'test-processor',
    });
  });

  describe('provider metadata', () => {
    it('should have correct name', () => {
      expect(provider.name).toBe('google');
    });

    it('should support expected operations', () => {
      expect(provider.supportedOperations).toContain('document.ocr');
      expect(provider.supportedOperations).toContain('document.extract_tables');
      expect(provider.supportedOperations).toContain('document.extract_fields');
      expect(provider.supportedOperations).toContain('image.describe');
    });

    it('should use keyFile when provided', () => {
      const p = new TestGoogleProvider({ projectId: 'p', keyFile: '/path/to/key.json' });
      expect(p['clientOptions'].keyFilename).toBe('/path/to/key.json');
    });
  });

  describe('execute', () => {
    it('should execute document.ocr with plain_text format', async () => {
      const result = await provider.execute({
        operation: 'document.ocr',
        config: {},
        params: {
          image_data: Buffer.from('test-image'),
          output_format: 'plain_text',
          mime_type: 'image/png',
        },
      });

      expect(result.data).toBeDefined();
      expect(result.mimeType).toBe('text/plain');
    });

    it('should execute document.ocr with structured_json format', async () => {
      const result = await provider.execute({
        operation: 'document.ocr',
        config: {},
        params: { image_data: Buffer.from('test'), output_format: 'structured_json' },
      });

      expect(result.mimeType).toBe('application/json');
    });

    it('should execute document.ocr with markdown format', async () => {
      const result = await provider.execute({
        operation: 'document.ocr',
        config: {},
        params: { image_data: Buffer.from('test'), output_format: 'markdown' },
      });

      expect(result.mimeType).toBe('text/markdown');
    });

    it('should execute document.extract_tables', async () => {
      const result = await provider.execute({
        operation: 'document.extract_tables',
        config: {},
        params: { image_data: Buffer.from('test'), output_format: 'markdown' },
      });

      expect(result.mimeType).toBe('text/markdown');
    });

    it('should execute document.extract_tables with json', async () => {
      const result = await provider.execute({
        operation: 'document.extract_tables',
        config: {},
        params: { image_data: Buffer.from('test'), output_format: 'json' },
      });

      expect(result.mimeType).toBe('application/json');
    });

    it('should execute document.extract_fields', async () => {
      const result = await provider.execute({
        operation: 'document.extract_fields',
        config: {},
        params: {
          image_data: Buffer.from('test'),
          field_schema: { name: 'string', date: 'date', amount: 'number' },
        },
      });

      expect(result.mimeType).toBe('application/json');
    });

    it('should execute image.describe', async () => {
      const result = await provider.execute({
        operation: 'image.describe',
        config: {},
        params: { image_data: Buffer.from('test'), detail_level: 'detailed' },
      });

      expect(result.mimeType).toBe('text/plain');
    });

    it('should execute image.describe with brief detail', async () => {
      const result = await provider.execute({
        operation: 'image.describe',
        config: {},
        params: { image_data: Buffer.from('test'), detail_level: 'brief' },
      });

      expect(result.mimeType).toBe('text/plain');
    });

    it('should throw error for unsupported operation', async () => {
      await expect(
        provider.execute({
          operation: 'unknown.operation',
          config: {},
          params: {},
        }),
      ).rejects.toThrow('Unsupported operation');
    });
  });

  describe('healthCheck', () => {
    it('should return healthy when processor exists', async () => {
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(true);
      expect(health).toHaveProperty('latency');
    });

    it('should return healthy when no processor ID configured', async () => {
      const p = new TestGoogleProvider({ projectId: 'test-project' });
      const health = await p.healthCheck();
      expect(health.healthy).toBe(true);
    });

    it('should return unhealthy on error', async () => {
      mockGetProcessor.mockRejectedValueOnce(new Error('Not found'));
      const health = await provider.healthCheck();
      expect(health.healthy).toBe(false);
      expect(health.error).toBeDefined();
    });
  });

  describe('estimateCost', () => {
    it('should return zero for unknown operation', async () => {
      const result = await provider.estimateCost({ operation: 'unknown', params: {}, config: {} });
      expect(result.costUsd).toBe(0);
    });

    it('should estimate cost for known operation', async () => {
      const result = await provider.estimateCost({
        operation: 'document.ocr',
        params: {},
        config: {},
      });
      expect(result.costUsd).toBeGreaterThan(0);
    });
  });

  describe('formatAsMarkdown', () => {
    it('should format document text as markdown', () => {
      const doc = {
        pages: [
          {
            paragraphs: [
              { layout: { textAnchor: { content: 'Hello' } } },
              { layout: { textAnchor: { content: 'World' } } },
            ],
          },
        ],
      };
      const md = provider.formatAsMarkdown(doc);
      expect(md).toBe('Hello\nWorld');
    });

    it('should return empty string for empty document', () => {
      expect(provider.formatAsMarkdown({})).toBe('');
      expect(provider.formatAsMarkdown({ pages: [{ blocks: [] }] })).toBe('');
    });
  });

  describe('extractTablesFromDocument and tableToMarkdown', () => {
    it('should extract tables and convert to markdown', () => {
      const doc = {
        pages: [
          {
            tables: [
              {
                headerRows: [
                  {
                    cells: [
                      { layout: { textAnchor: { content: 'A' } } },
                      { layout: { textAnchor: { content: 'B' } } },
                    ],
                  },
                ],
                bodyRows: [
                  {
                    cells: [
                      { layout: { textAnchor: { content: '1' } } },
                      { layout: { textAnchor: { content: '2' } } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      const tables = provider.extractTablesFromDocument(doc);
      expect(tables).toHaveLength(1);
      expect(tables[0].headers).toEqual(['A', 'B']);

      const md = provider.tableToMarkdown(tables[0]);
      expect(md).toContain('| A | B |');
      expect(md).toContain('| 1 | 2 |');
    });
  });

  describe('extractFieldsFromDocument', () => {
    it('should extract and convert fields by type', () => {
      const doc = {
        pages: [
          {
            formFields: [
              {
                fieldName: { textAnchor: { content: 'name' } },
                fieldValue: { textAnchor: { content: 'John' } },
              },
              {
                fieldName: { textAnchor: { content: 'age' } },
                fieldValue: { textAnchor: { content: '25' } },
              },
              {
                fieldName: { textAnchor: { content: 'active' } },
                fieldValue: { textAnchor: { content: 'true' } },
              },
              {
                fieldName: { textAnchor: { content: 'start_date' } },
                fieldValue: { textAnchor: { content: '2024-01-15' } },
              },
            ],
          },
        ],
      };
      const schema = { name: 'string', age: 'number', active: 'boolean', start_date: 'date' };
      const extracted = provider.extractFieldsFromDocument(doc, schema);
      expect(extracted.name).toBe('John');
      expect(extracted.age).toBe(25);
      expect(extracted.active).toBe(true);
      expect(extracted.start_date).toBeDefined();
    });

    it('should return null for missing fields', () => {
      const doc = { pages: [{ formFields: [] }] };
      const extracted = provider.extractFieldsFromDocument(doc, { missing: 'string' });
      expect(extracted.missing).toBeNull();
    });
  });

  describe('convertType', () => {
    it('should convert to number', () => {
      expect(provider.convertType('42', 'number')).toBe(42);
    });

    it('should convert to boolean', () => {
      expect(provider.convertType('true', 'boolean')).toBe(true);
      expect(provider.convertType('yes', 'boolean')).toBe(true);
    });

    it('should convert to date', () => {
      const result = provider.convertType('2024-01-15', 'date');
      expect(result).toContain('2024');
    });

    it('should default to string', () => {
      expect(provider.convertType('hello', 'string')).toBe('hello');
    });
  });

  describe('getDescribePrompt', () => {
    it('should return brief prompt', () => {
      expect(provider.getDescribePrompt('brief')).toContain('1-2 sentences');
    });

    it('should return structured prompt', () => {
      expect(provider.getDescribePrompt('structured')).toContain('structured');
    });

    it('should default to detailed', () => {
      expect(provider.getDescribePrompt('unknown')).toContain('detailed');
    });
  });

  describe('isNonRetryableError', () => {
    it('should detect non-retryable errors', () => {
      expect(provider.isNonRetryableError(new Error('permission denied'))).toBe(true);
      expect(provider.isNonRetryableError(new Error('invalid credentials'))).toBe(true);
      expect(provider.isNonRetryableError(new Error('project not found'))).toBe(true);
      expect(provider.isNonRetryableError(new Error('processor not found'))).toBe(true);
      expect(provider.isNonRetryableError(new Error('quota exceeded'))).toBe(true);
    });

    it('should allow retry for transient errors', () => {
      expect(provider.isNonRetryableError(new Error('network timeout'))).toBe(false);
    });
  });
});

describe('index exports', () => {
  it('should export all expected symbols', async () => {
    const mod = await import('./index.js');
    expect(mod.GoogleProvider).toBeDefined();
    expect(mod.defineGoogleProvider).toBeDefined();
  });
});

describe('GoogleProvider.cacheConfig (F2)', () => {
  it('hashes document_data into document_sha256 so DocAI cache keys stay compact', () => {
    const out = GoogleProvider.cacheConfig.normalize({
      document_data: Buffer.from('pdf-bytes'),
      processor_id: 'projects/x/locations/us/processors/p1',
      mime_type: 'application/pdf',
    });
    expect(typeof out.document_sha256).toBe('string');
    expect((out.document_sha256 as string).length).toBe(64);
    expect(out).not.toHaveProperty('document_data');
    expect(out.processor_id).toBe('projects/x/locations/us/processors/p1');
  });

  it('honors explicit `seed` for Gemini determinism', () => {
    const out = GoogleProvider.cacheConfig.normalize({
      prompt: '  hi ',
      model: 'gemini-1.5-pro',
      seed: 42,
    });
    expect(out).toEqual({ prompt: 'hi', model: 'gemini-1.5-pro', seed: 42 });
  });
});
