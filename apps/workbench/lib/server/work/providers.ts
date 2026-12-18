import { McpRelay, READ_TOOLS } from './mcp-relay';
import { isExternalId, ProviderError, type ConnectionStatus, type ExternalReview, type ExternalTask, type ExternalTaskProvider, type TaskPage } from './external-task';
import { parseReview, parseTask, parseTaskList, PROVIDER, toolPayload } from './we-adp-parse';

/** The live WE-ADP provider: the `developer` MCP through the relay, read tools only. */
/** The statuses list_my_trds accepts, as its description names them. */
const LIST_STATUSES = ['RUNNING', 'WAIT', 'DONE'] as const;

export class WeAdpProvider implements ExternalTaskProvider {
  readonly provider = PROVIDER;
  readonly demo = false;

  constructor(private readonly relay: McpRelay) {}

  async getConnectionStatus(): Promise<ConnectionStatus> {
    try {
      const tools = await this.relay.connect();
      const capabilities = READ_TOOLS.filter(tool => tools.includes(tool));
      const missing = READ_TOOLS.filter(tool => !tools.includes(tool));
      return {
        provider: this.provider, demo: false, capabilities,
        state: capabilities.includes('list_my_trds') ? 'connected' : 'error',
        message: missing.length ? `Connected, but the server does not offer: ${missing.join(', ')}.` : 'Connected. Read-only.',
      };
    } catch (error) {
      const kind = error instanceof ProviderError ? error.kind : 'unavailable';
      return {
        provider: this.provider, demo: false, capabilities: [],
        state: kind === 'auth-required' ? 'auth-required' : 'unavailable',
        message: error instanceof ProviderError ? error.message : 'The WE-ADP relay could not be started.',
      };
    }
  }

  /**
   * Every status is asked for by name (the tool's own WAIT, RUNNING and DONE), in turn on
   * the one relay, and the lists are merged by TRD number, so the result does not depend
   * on what the tool returns when no status is given.
   */
  async listMyTasks(signal?: AbortSignal): Promise<TaskPage> {
    const tasks: ExternalTask[] = [];
    const seen = new Set<string>();
    for (const status of LIST_STATUSES) {
      for (const task of parseTaskList(toolPayload(await this.relay.call('list_my_trds', { status }, signal))).tasks) {
        if (seen.has(task.externalId)) continue;
        seen.add(task.externalId);
        tasks.push(task);
      }
    }
    return { tasks, truncated: false };
  }

  async getTask(externalId: string, signal?: AbortSignal): Promise<ExternalTask> {
    if (!isExternalId(externalId)) throw new ProviderError('not-found', 'Not a TRD number.');
    const task = parseTask(toolPayload(await this.relay.call('get_trd', { trdNumber: externalId }, signal)));
    if (task.externalId !== externalId) throw new ProviderError('invalid-response', 'WE-ADP answered with a different TRD.');
    return task;
  }

  async getReview(externalId: string, signal?: AbortSignal): Promise<ExternalReview | null> {
    if (!isExternalId(externalId)) return null;
    try {
      return parseReview(toolPayload(await this.relay.call('get_trd_review', { trdNumber: externalId }, signal)));
    } catch (error) {
      if (error instanceof ProviderError && (error.kind === 'not-found' || error.kind === 'missing-capability')) return null;
      throw error;
    }
  }
}

/*
 * Demo data. Every ID starts with DEMO- and every title with [Demo], so it can never be
 * mistaken for a real TRD; it is stored under its own provider name and is listed only
 * while the Demo source is selected.
 */
const DEMO: ExternalTask[] = [
  {
    provider: 'demo', externalId: 'DEMO-000000-001', title: '[Demo] 엑셀 다운로드 2차 인증 검증',
    description: 'Synthetic example. Excel download must require a second authentication step for administrators.\n\n관리자 엑셀 다운로드 시 2차 인증을 확인한다.',
    status: 'RUNNING', externalProjectId: 'demo-portal', externalProjectName: 'Demo portal', branch: 'feature/DEMO-000000-001',
    acceptanceCriteria: [
      { id: 'AC-01', text: 'Authentication is required before download' },
      { id: 'AC-02', text: 'Server-side validation rejects a missing second factor' },
      { id: 'AC-03', text: 'The second-factor session expires after 5 minutes' },
      { id: 'AC-04', text: 'The Excel file downloads with the expected columns' },
      { id: 'AC-05', text: 'Client-side validation shows the error message' },
    ],
  },
  {
    provider: 'demo', externalId: 'DEMO-000000-002', title: '[Demo] 가맹점 목록 검색 조건 추가',
    description: 'Synthetic example. Add a registration-date filter to the merchant list.',
    status: 'WAIT', externalProjectId: 'demo-portal', externalProjectName: 'Demo portal',
    acceptanceCriteria: [{ id: 'AC-01', text: 'The list filters by registration date range' }],
  },
  {
    provider: 'demo', externalId: 'DEMO-000000-003', title: '[Demo] 정산 배치 오류 메시지 개선',
    description: 'Synthetic example returned from review.', status: 'WAIT', revisionRound: '1',
    revisionReason: 'AC-02 was not met: the error message is not shown in Korean.',
    externalProjectId: 'demo-batch', externalProjectName: 'Demo batch',
    acceptanceCriteria: [
      { id: 'AC-01', text: 'The batch logs the failed record ID' },
      { id: 'AC-02', text: 'The operator sees the error message in Korean' },
    ],
  },
  {
    // Completed in WE-ADP while the local evidence is still incomplete and the review is
    // pending: the two sources disagree, and Axio must show both without reconciling them.
    provider: 'demo', externalId: 'DEMO-000000-004', title: '[Demo] 공지사항 첨부파일 크기 제한',
    description: 'Synthetic example completed in WE-ADP. Limit notice attachments to 10 MB.',
    status: 'DONE', externalProjectId: 'demo-portal', externalProjectName: 'Demo portal',
    acceptanceCriteria: [
      { id: 'AC-01', text: 'An attachment over 10 MB is rejected' },
      { id: 'AC-02', text: 'The size limit message is shown in the browser' },
      { id: 'AC-03', text: 'Existing attachments still download' },
    ],
  },
];

const DEMO_REVIEW: Record<string, ExternalReview> = {
  'DEMO-000000-004': {
    items: [
      { criterionId: 'AC-01', verdict: 'PENDING', text: 'An attachment over 10 MB is rejected' },
      { criterionId: 'AC-02', verdict: 'PENDING', text: 'The size limit message is shown in the browser' },
    ],
  },
  'DEMO-000000-003': {
    items: [{ criterionId: 'AC-02', verdict: 'FAIL', text: 'The operator sees the error message in Korean', reason: 'The message was shown in English on the operator screen.' }],
    reworkPrompt: 'Synthetic example: show the Korean message resource on the operator screen.',
  },
};

export class DemoProvider implements ExternalTaskProvider {
  readonly provider = 'demo';
  readonly demo = true;

  async getConnectionStatus(): Promise<ConnectionStatus> {
    return { provider: 'demo', demo: true, state: 'connected', capabilities: [...READ_TOOLS], message: 'Demo data. Not connected to WE-ADP.' };
  }

  async listMyTasks(): Promise<TaskPage> {
    return { tasks: DEMO.map(task => ({ ...task, acceptanceCriteria: [] })), truncated: false };
  }

  async getTask(externalId: string): Promise<ExternalTask> {
    const task = DEMO.find(entry => entry.externalId === externalId);
    if (!task) throw new ProviderError('not-found', 'No such demo TRD.');
    return structuredClone(task);
  }

  async getReview(externalId: string): Promise<ExternalReview | null> {
    return DEMO_REVIEW[externalId] ? structuredClone(DEMO_REVIEW[externalId]) : null;
  }
}
