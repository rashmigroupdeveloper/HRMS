import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

// Run cancellation in another process: the original failure was an uncaught Undici producer error, which would
// otherwise terminate the test runner. Exercise real TCP disconnects while a finite authenticated export prepares.
it('finishes safely when a browser disconnects before an export is ready, and still serves complete exports', async () => {
  const handler = new URL('./handler.ts', import.meta.url).href
  const procedures = new URL('./procedures.ts', import.meta.url).href
  const script = `
    import http from 'node:http';
    import express from 'express';
    import { createRpcMiddleware } from ${JSON.stringify(handler)};
    import { authedProcedure, publicProcedure } from ${JSON.stringify(procedures)};
    const bytes = new Uint8Array(4 * 1024 * 1024).fill(65);
    const router = {
      review: authedProcedure.handler(async () => {
        await new Promise(resolve => setTimeout(resolve, 80));
        return new File([bytes], 'review.xlsx');
      }),
      health: { check: publicProcedure.handler(() => ({ ok: true })) },
    };
    const app = express();
    app.use(createRpcMiddleware(router, {
      resolveUser: async () => ({ employeeId: 0, employeeCode: 'SYSTEM', mustChangePassword: false }),
      resolveCandidate: async () => null,
    }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const port = server.address().port;
    for (let i = 0; i < 25; i++) {
      await new Promise(resolve => {
        const request = http.request({ host: '127.0.0.1', port, path: '/api/rpc/review', method: 'POST', headers: { 'content-type': 'application/json' } });
        request.on('error', resolve);
        request.end('{"json":null}');
        setTimeout(() => { request.destroy(); resolve(); }, 30);
      });
    }
    await new Promise(resolve => setTimeout(resolve, 200));
    const options = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"json":null}' };
    const health = await fetch('http://127.0.0.1:' + port + '/api/rpc/health/check', options);
    if (!health.ok) throw new Error('Server stopped serving after disconnect');
    const exportResponse = await fetch('http://127.0.0.1:' + port + '/api/rpc/review', options);
    const payload = await exportResponse.text();
    if (!exportResponse.ok || !payload.includes('review.xlsx') || !payload.includes('AAAA')) throw new Error('Complete export changed');
    console.log('25 cancelled exports; health and complete export passed');
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  `
  const { stdout } = await promisify(execFile)(process.execPath, ['--conditions=development', '--import', 'tsx', '--input-type=module', '-e', script], { timeout: 15_000, maxBuffer: 1024 * 1024 })
  expect(stdout).toContain('25 cancelled exports; health and complete export passed')
})
