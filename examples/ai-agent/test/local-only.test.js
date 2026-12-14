import { describe, it, expect } from 'vitest';
import { localOnly } from '../local-only.js';

const handler = localOnly(() => new Response('agent'), { port: 3100 });

function request(host) {
  return new Request(`http://${host}/`, { headers: { host } });
}

describe('localOnly', () => {
  it.each(['localhost:3100', '127.0.0.1:3100', '[::1]:3100', 'LOCALHOST:3100'])(
    'answers a request for %s',
    async (host) => {
      const response = await handler(request(host));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('agent');
    }
  );

  it.each([
    ['a rebound domain', 'evil.example:3100'],
    ['another port', 'localhost:8080'],
    ['no port', 'localhost'],
  ])(
    'refuses %s, as a DNS-rebinding page would send it',
    async (_label, host) => {
      const response = await handler(request(host));
      expect(response.status).toBe(421);
      expect(await response.text()).toContain('http://localhost:3100');
    }
  );
});
