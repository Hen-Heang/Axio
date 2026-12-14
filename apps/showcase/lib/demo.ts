/*
 * Synthetic fixtures for the interactive demo. Every name, path and reply here was
 * written for the demo: no real project, company, task or AI output. Nothing is sent
 * anywhere; the demo only switches between these values in the browser.
 */
export const DEMO_PROJECTS = [
  { id: 'spring-boot-demo-api', name: 'Spring Boot Demo API', root: '~/code/spring-boot-demo-api', stack: 'Maven · Java sources in src/main/java' },
  { id: 'nextjs-demo-web', name: 'Next.js Demo Web', root: '~/code/nextjs-demo-web', stack: 'npm · Next.js App Router' },
] as const;

export const DEMO_TASK = {
  title: 'Improve API request validation',
  description: [
    'POST /orders accepts invalid payloads and fails with HTTP 500.',
    'Reject invalid input with HTTP 400 and a field-level error list.',
    'Out of scope: authentication changes.',
  ],
  checks: ['Existing order tests still pass'],
};

export interface DemoTemplate {
  id: string;
  title: string;
  phase: string;
  summary: string;
  body: string;
}

/** Abbreviated versions of three built-in templates; Axio's own are longer. */
export const DEMO_TEMPLATES: readonly DemoTemplate[] = [
  {
    id: 'investigate',
    title: 'Investigate',
    phase: 'investigate',
    summary: 'Establish what is actually true in the codebase before planning.',
    body: `You are working on one task in the repository at {{project.root}} (project "{{project.name}}").

Task: {{task.title}}
Details:
{{task.description}}

Follow the "Investigate" procedure:
1. Locate the code the task touches and read its direct dependencies.
2. Report what is true now, with file references. Separate facts from guesses.
3. List open questions. Do not change any file.`,
  },
  {
    id: 'plan-feature',
    title: 'Plan a feature',
    phase: 'plan',
    summary: 'Turn the findings into a bounded plan with acceptance checks.',
    body: `You are working on one task in the repository at {{project.root}} (project "{{project.name}}").

Task: {{task.title}}
Details:
{{task.description}}

Follow the "Plan feature" procedure:
1. Propose the smallest change that meets the requirement.
2. Name every file you expect to change and why.
3. Propose observable acceptance checks. Do not change any file.`,
  },
  {
    id: 'debug',
    title: 'Debug',
    phase: 'investigate',
    summary: 'Diagnose a failure before changing anything.',
    body: `You are working on one task in the repository at {{project.root}} (project "{{project.name}}").

Task: {{task.title}}
Details:
{{task.description}}

Follow the "Debug" procedure:
1. Reproduce the failure from the description, in reasoning only.
2. Identify the most likely cause, with the evidence for it.
3. Suggest the smallest fix. Do not change any file.`,
  },
];

export function renderTemplate(template: DemoTemplate, projectId: string): string {
  const project = DEMO_PROJECTS.find(item => item.id === projectId) ?? DEMO_PROJECTS[0];
  return template.body
    .replaceAll('{{project.root}}', project.root)
    .replaceAll('{{project.name}}', project.name)
    .replaceAll('{{task.title}}', DEMO_TASK.title)
    .replaceAll('{{task.description}}', DEMO_TASK.description.join('\n'));
}

export const DEMO_REPLY = {
  findings: [
    'POST /orders binds CreateOrderRequest without @Valid, so its constraint annotations are never evaluated.',
    'quantity has no lower bound; a quantity of 0 or less reaches OrderService.',
    'Validation failures surface as HTTP 500 because no handler maps MethodArgumentNotValidException.',
  ],
  files: ['src/main/java/com/example/demo/order/OrderController.java', 'src/main/java/com/example/demo/order/CreateOrderRequest.java'],
  questions: ['Should an unknown productId be a validation error (400) or a not-found error (404)?'],
};

export const DEMO_PLAN = [
  { step: 'Validate the request body', detail: 'Add @Valid to the @RequestBody parameter in OrderController.' },
  { step: 'Declare the constraints', detail: '@NotBlank customerId, @NotNull productId, @Min(1) quantity on CreateOrderRequest.' },
  { step: 'Map validation errors to 400', detail: 'A @RestControllerAdvice that returns a field-level error list for MethodArgumentNotValidException.' },
  { step: 'Test both paths', detail: 'Controller tests for a rejected and an accepted request.' },
] as const;

export const DEMO_RESULT = {
  goal: 'Improve API request validation',
  reportedState: 'partial',
  completed: ['Investigated request binding in OrderController and CreateOrderRequest'],
  changedFiles: [] as string[],
  decisions: ['Return HTTP 400 with field-level errors rather than a generic message'],
  nextSteps: ['Approve the plan', 'Implement the constraints and the error handler'],
  validation: ['Nothing was run; this is an investigation'],
};

export const DEMO_CHECKS = [
  'A request with quantity 0 is rejected with HTTP 400',
  'A missing customerId is reported as a field error',
  'A valid request still creates the order',
] as const;
