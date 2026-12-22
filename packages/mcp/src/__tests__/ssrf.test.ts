import { describe, expect, it } from 'vitest';
import { ToolSourceError } from '@mera/tools';
import {
  assertSafeMcpUrl,
  assertSafeMcpUrlSyntax,
  createSafeFetch,
  isPrivateAddress,
  isPrivateIpv4,
  isPrivateIpv6,
  safeFetch,
} from '../ssrf';
import type { DnsResolver } from '../ssrf';

function expectToolError(code: string, run: () => unknown): Promise<ToolSourceError> {
  return Promise.resolve()
    .then(run)
    .then(
      () => {
        throw new Error('Expected ToolSourceError');
      },
      (error: unknown) => {
        expect(error).toBeInstanceOf(ToolSourceError);
        expect((error as ToolSourceError).code).toBe(code);
        return error as ToolSourceError;
      },
    );
}

describe('IP classification', () => {
  it('classifies private, loopback, link-local and metadata IPv4 ranges', () => {
    const blocked = [
      '0.0.0.0',
      '0.1.2.3',
      '10.0.0.1',
      '10.255.255.255',
      '100.64.0.1',
      '127.0.0.1',
      '127.8.9.10',
      '169.254.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.0.0.1',
      '192.0.2.1',
      '192.168.0.1',
      '192.168.255.255',
      '198.18.0.1',
      '198.51.100.1',
      '203.0.113.1',
      '224.0.0.1',
      '255.255.255.255',
    ];
    for (const address of blocked) {
      expect(isPrivateIpv4(address), address).toBe(true);
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it('allows public IPv4 addresses', () => {
    const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '11.0.0.1', '172.15.255.255', '172.32.0.1', '192.169.0.1'];
    for (const address of allowed) {
      expect(isPrivateIpv4(address), address).toBe(false);
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });

  it('classifies private and mapped IPv6 ranges', () => {
    const blocked = [
      '::',
      '::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'febf::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:192.168.1.1',
      '::ffff:169.254.169.254',
      '0:0:0:0:0:ffff:7f00:1',
    ];
    for (const address of blocked) {
      expect(isPrivateIpv6(address), address).toBe(true);
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it('allows public IPv6 addresses', () => {
    const allowed = ['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8'];
    for (const address of allowed) {
      expect(isPrivateIpv6(address), address).toBe(false);
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });
});

describe('assertSafeMcpUrlSyntax', () => {
  it('allows public HTTPS URLs', () => {
    const url = assertSafeMcpUrlSyntax('https://mcp.example.com/mcp');
    expect(url.hostname).toBe('mcp.example.com');
    expect(assertSafeMcpUrlSyntax('https://93.184.216.34/mcp').protocol).toBe('https:');
    expect(assertSafeMcpUrlSyntax('https://[2606:4700:4700::1111]/mcp').protocol).toBe('https:');
  });

  it('accepts only http and https schemes', () => {
    for (const raw of ['file:///etc/passwd', 'ftp://example.com/mcp', 'ws://example.com/mcp', 'gopher://example.com']) {
      expect(() => assertSafeMcpUrlSyntax(raw)).toThrowError(ToolSourceError);
      try {
        assertSafeMcpUrlSyntax(raw);
      } catch (error) {
        expect((error as ToolSourceError).code).toBe('ssrf');
      }
    }
    expect(() => assertSafeMcpUrlSyntax('not a url')).toThrowError(ToolSourceError);
  });

  it('requires HTTPS unless private networks are allowed', () => {
    expect(() => assertSafeMcpUrlSyntax('http://mcp.example.com/mcp')).toThrowError(ToolSourceError);
    const allowed = assertSafeMcpUrlSyntax('http://mcp.example.com/mcp', {
      allowPrivateNetwork: true,
    });
    expect(allowed.protocol).toBe('http:');
  });

  it('blocks localhost variants unless allowPrivateNetwork is true', () => {
    for (const raw of ['https://localhost/mcp', 'https://LOCALHOST./mcp', 'https://api.localhost/mcp']) {
      expect(() => assertSafeMcpUrlSyntax(raw), raw).toThrowError(ToolSourceError);
    }
    expect(
      assertSafeMcpUrlSyntax('http://localhost:8080/mcp', { allowPrivateNetwork: true }).port,
    ).toBe('8080');
    expect(
      assertSafeMcpUrlSyntax('https://api.localhost/mcp', { allowPrivateNetwork: true }).hostname,
    ).toBe('api.localhost');
  });

  it('blocks private and metadata IP literals', () => {
    const blocked = [
      'https://127.0.0.1/mcp',
      'https://10.1.2.3/mcp',
      'https://172.20.0.1/mcp',
      'https://192.168.1.10/mcp',
      'https://169.254.1.1/mcp',
      'https://169.254.169.254/latest/meta-data',
      'https://0.0.0.0/mcp',
      'https://[::1]/mcp',
      'https://[fc00::1]/mcp',
      'https://[fd00:ec2::254]/mcp',
      'https://[fe80::1]/mcp',
      'https://[::ffff:127.0.0.1]/mcp',
      'https://[::ffff:10.0.0.1]/mcp',
      'https://[::ffff:169.254.169.254]/mcp',
    ];
    for (const raw of blocked) {
      expect(() => assertSafeMcpUrlSyntax(raw), raw).toThrowError(ToolSourceError);
    }
  });

  it('allows private targets under allowPrivateNetwork but keeps metadata blocked', () => {
    expect(
      assertSafeMcpUrlSyntax('http://127.0.0.1:3000/mcp', { allowPrivateNetwork: true }).port,
    ).toBe('3000');
    expect(
      assertSafeMcpUrlSyntax('https://10.0.0.5/mcp', { allowPrivateNetwork: true }).hostname,
    ).toBe('10.0.0.5');
    expect(
      assertSafeMcpUrlSyntax('http://[::1]:8080/mcp', { allowPrivateNetwork: true }).hostname,
    ).toBe('[::1]');
    for (const raw of ['https://169.254.169.254/latest', 'http://169.254.169.254/', 'https://[fd00:ec2::254]/']) {
      expect(() => assertSafeMcpUrlSyntax(raw, { allowPrivateNetwork: true }), raw).toThrowError(
        ToolSourceError,
      );
    }
  });
});

describe('assertSafeMcpUrl', () => {
  it('returns IP literals without DNS lookups', async () => {
    const lookup: DnsResolver = () => {
      throw new Error('lookup should not be called');
    };
    const url = await assertSafeMcpUrl('https://93.184.216.34/mcp', { lookup });
    expect(url.hostname).toBe('93.184.216.34');
  });

  it('blocks hostnames resolving to private or metadata addresses', async () => {
    const privateLookup: DnsResolver = async () => [{ address: '10.0.0.8', family: 4 }];
    await expectToolError('ssrf', () =>
      assertSafeMcpUrl('https://internal.example.com/mcp', { lookup: privateLookup }),
    );

    const mixedLookup: DnsResolver = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ];
    await expectToolError('ssrf', () =>
      assertSafeMcpUrl('https://mixed.example.com/mcp', { lookup: mixedLookup }),
    );

    const metadataLookup: DnsResolver = async () => [{ address: '169.254.169.254', family: 4 }];
    await expectToolError('ssrf', () =>
      assertSafeMcpUrl('https://metadata.example.com/latest', {
        lookup: metadataLookup,
        allowPrivateNetwork: true,
      }),
    );
  });

  it('allows public resolutions and private resolutions when opted in', async () => {
    const publicLookup: DnsResolver = async () => [{ address: '93.184.216.34', family: 4 }];
    const url = await assertSafeMcpUrl('https://mcp.example.com/mcp', { lookup: publicLookup });
    expect(url.href).toBe('https://mcp.example.com/mcp');

    const privateLookup: DnsResolver = async () => [{ address: '192.168.1.20', family: 4 }];
    const local = await assertSafeMcpUrl('https://mcp.lan.example/mcp', {
      lookup: privateLookup,
      allowPrivateNetwork: true,
    });
    expect(local.href).toBe('https://mcp.lan.example/mcp');
  });

  it('maps DNS failures to a connection error', async () => {
    const failingLookup: DnsResolver = async () => {
      throw new Error('ENOTFOUND');
    };
    await expectToolError('connection', () =>
      assertSafeMcpUrl('https://missing.example.com/mcp', { lookup: failingLookup }),
    );
  });
});

describe('safeFetch', () => {
  it('validates URLs before calling the underlying fetch', async () => {
    let called = false;
    const fakeFetch: typeof fetch = async () => {
      called = true;
      return new Response('ok');
    };
    await expectToolError('ssrf', () =>
      safeFetch('http://example.com/mcp', {}, { fetch: fakeFetch }),
    );
    await expectToolError('ssrf', () =>
      safeFetch('file:///etc/passwd', {}, { fetch: fakeFetch }),
    );
    expect(called).toBe(false);
  });

  it('sets redirect manual and passes a combined abort signal', async () => {
    let seenInit: RequestInit | undefined;
    const fakeFetch: typeof fetch = async (_input, init) => {
      seenInit = init;
      return new Response('ok', { status: 200 });
    };
    const controller = new AbortController();
    const response = await safeFetch(
      'https://93.184.216.34/mcp',
      { method: 'POST', body: '{}', signal: controller.signal },
      { fetch: fakeFetch },
    );
    expect(response.status).toBe(200);
    expect(seenInit?.redirect).toBe('manual');
    expect(seenInit?.signal).toBeInstanceOf(AbortSignal);
    expect(seenInit?.signal?.aborted).toBe(false);
  });

  it('rejects redirects to unsafe targets without following them', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/admin' },
      });
    };
    await expectToolError('ssrf', () =>
      safeFetch('https://93.184.216.34/mcp', {}, { fetch: fakeFetch }),
    );
    expect(calls).toBe(1);
  });

  it('follows redirects to safe targets after validation', async () => {
    const seen: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      seen.push(url);
      if (seen.length === 1) {
        return new Response(null, {
          status: 307,
          headers: { location: 'https://1.1.1.1/mcp' },
        });
      }
      return new Response('ok', { status: 200 });
    };
    const response = await safeFetch('https://93.184.216.34/mcp', {}, { fetch: fakeFetch });
    expect(response.status).toBe(200);
    expect(seen).toEqual(['https://93.184.216.34/mcp', 'https://1.1.1.1/mcp']);
  });

  it('stops after too many redirects', async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://93.184.216.34/loop' },
      });
    await expectToolError('ssrf', () =>
      safeFetch('https://93.184.216.34/mcp', {}, { fetch: fakeFetch, maxRedirects: 2 }),
    );
  });

  it('times out slow requests with a ToolSourceError', async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error('missing abort signal'));
          return;
        }
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    await expectToolError('timeout', () =>
      safeFetch('https://93.184.216.34/mcp', {}, { fetch: hangingFetch, timeoutMs: 10 }),
    );
  });

  it('allows private targets when opted in', async () => {
    const fakeFetch: typeof fetch = async () => new Response('ok', { status: 200 });
    const response = await safeFetch(
      'http://127.0.0.1:8080/mcp',
      {},
      { fetch: fakeFetch, allowPrivateNetwork: true },
    );
    expect(response.status).toBe(200);
  });

  it('createSafeFetch returns a reusable wrapper', async () => {
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      calls.push(typeof input === 'string' ? input : input.toString());
      return new Response('ok');
    };
    const fetchFn = createSafeFetch({ fetch: fakeFetch });
    await fetchFn('https://93.184.216.34/one');
    await fetchFn('https://1.1.1.1/two');
    expect(calls).toEqual(['https://93.184.216.34/one', 'https://1.1.1.1/two']);
  });
});
