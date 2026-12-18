// A synthetic local service for the service manager's tests. Modes:
//   serve  — listen on PORT (or a free port), announce the URL, and start a child that
//            writes its pid to CHILD_PID_FILE, so a test can see the whole group end.
//   silent — listen but never announce a URL.
//   crash  — exit with code 3 after a moment.
//   job    — print a line and exit with EXIT_CODE (default 0).
//   health — listen and announce, but answer /health with 503 until HEALTHY_AFTER_MS passed.
//   worker — open no port; print "worker ready" after a moment and keep running.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const mode = process.argv[2] ?? 'serve';
if (mode === 'job') {
  console.log('job ran');
  process.exit(Number(process.env.EXIT_CODE ?? 0));
}
if (mode === 'worker') {
  console.log('worker starting');
  setTimeout(() => process.stdout.write('worker re'), 50);
  setTimeout(() => console.log('ady to take jobs'), 100);
  setInterval(() => {}, 1000);
} else if (mode === 'crash') {
  console.error('starting, then failing');
  setTimeout(() => process.exit(3), 100);
} else {
  const started = Date.now();
  const healthyAfter = Number(process.env.HEALTHY_AFTER_MS ?? 0);
  const server = createServer((request, response) => {
    if (mode === 'health' && request.url === '/health') {
      response.statusCode = Date.now() - started >= healthyAfter ? 200 : 503;
      response.end(response.statusCode === 200 ? 'up' : 'starting');
      return;
    }
    response.end('ok');
  });
  server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
    const { port } = server.address();
    if (mode === 'serve' || mode === 'health') console.log(`  ➜  Local:   http://localhost:${port}/`);
    if (process.env.CHILD_PID_FILE) {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      writeFileSync(process.env.CHILD_PID_FILE, String(child.pid));
    }
  });
}
