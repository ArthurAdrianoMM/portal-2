import { describe, expect, it } from 'vitest';
import { PortalError } from '../src/core/index.js';
import { LoginLimit, MAX_PER_ADDRESS, MAX_PER_USER, WINDOW_MS } from '../src/http/login-limit.js';

const refused = async () => {
  throw new PortalError('login_falhou', 'não');
};
const accepted = async () => 'entrou';

async function refuse(limit: LoginLimit, times: number, user: (i: number) => string, address?: string) {
  for (let i = 0; i < times; i++) await expect(limit.run(user(i), address, refused)).rejects.toMatchObject({ code: 'login_falhou' });
}

describe('login limit', () => {
  it('stops a user after too many refused logins, without asking the portal, until the window ends', async () => {
    const clock = { now: 0 };
    const limit = new LoginLimit(() => clock.now);
    await refuse(limit, MAX_PER_USER, () => 'aluno');
    let asked = false;
    const login = async () => {
      asked = true;
    };
    await expect(limit.run('ALUNO', undefined, login)).rejects.toMatchObject({ code: 'muitas_tentativas' });
    expect(asked).toBe(false);
    expect(await limit.run('outro', undefined, accepted)).toBe('entrou');

    clock.now = WINDOW_MS;
    expect(await limit.run('aluno', undefined, accepted)).toBe('entrou');
  });

  it('stops an address that tries many users', async () => {
    const limit = new LoginLimit();
    await refuse(limit, MAX_PER_ADDRESS, (i) => `aluno${i}`, '203.0.113.1');
    await expect(limit.run('novo', '203.0.113.1', accepted)).rejects.toMatchObject({ code: 'muitas_tentativas' });
    expect(await limit.run('novo', '203.0.113.2', accepted)).toBe('entrou');
  });

  it('counts attempts in progress, so many at once do not slip through', async () => {
    const limit = new LoginLimit();
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => limit.run('aluno', undefined, refused)));
    const codes = results.map((result) => (result.status === 'rejected' ? result.reason.code : 'ok'));
    expect(codes.filter((code) => code === 'login_falhou')).toHaveLength(MAX_PER_USER);
  });

  it('forgets the count of a user who gets in, and ignores a portal that is down', async () => {
    const limit = new LoginLimit();
    const down = async () => {
      throw new PortalError('portal_indisponivel', 'fora do ar');
    };
    for (let i = 0; i < MAX_PER_USER * 2; i++) await expect(limit.run('aluno', undefined, down)).rejects.toThrow();
    await refuse(limit, MAX_PER_USER - 1, () => 'aluno');
    await limit.run('aluno', undefined, accepted);
    await refuse(limit, MAX_PER_USER, () => 'aluno');
  });
});
