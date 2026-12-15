// A stand-in shell for terminal tests: no real shell runs. It reports where it started
// and whether Axio's token reached it, then answers each line it receives.
process.stdout.write(`FAKE-SHELL cwd=${process.cwd()} token=${process.env.AX_WORKBENCH_TOKEN ? 'present' : 'absent'} key=${process.env.ANTHROPIC_API_KEY ? 'present' : 'absent'} term=${process.env.AXIO_TERMINAL ?? ''}\r\n> `);
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.search(/\r|\n/)) !== -1) {
    const line = buffer.slice(0, end).trim();
    buffer = buffer.slice(end + 1);
    if (!line) continue;
    if (line === 'exit') process.exit(3);
    // Lots of output at once, for the slow-reader test.
    if (line === 'flood') {
      for (let index = 0; index < 40_000; index += 1) process.stdout.write(`flood line ${index} ${'#'.repeat(90)}\r\n`);
      process.stdout.write('> ');
      continue;
    }
    process.stdout.write(`\r\nfake-shell echo: ${line}\r\n> `);
  }
});
