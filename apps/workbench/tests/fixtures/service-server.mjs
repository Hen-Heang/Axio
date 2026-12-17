// A synthetic local service for the service manager's tests. Modes:
//   serve  — listen on PORT (or a free port), announce the URL, and start a child that
//            writes its pid to CHILD_PID_FILE, so a test can see the whole group end.
//   silent — listen but never announce a URL.
//   crash  — exit with code 3 after a moment.
//   job    — print a line and exit with EXIT_CODE (default 0).
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const mode = process.argv[2] ?? 'serve';
if (mode === 'job') {
  console.log('job ran');
  process.exit(Number(process.env.EXIT_CODE ?? 0));
}
if (mode === 'crash') {
  console.error('starting, then failing');
  setTimeout(() => process.exit(3), 100);
} else {
  const server = createServer((_request, response) => response.end('ok'));
  server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
    const { port } = server.address();
    if (mode === 'serve') console.log(`  ➜  Local:   http://localhost:${port}/`);
    if (process.env.CHILD_PID_FILE) {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      writeFileSync(process.env.CHILD_PID_FILE, String(child.pid));
    }
  });
}
