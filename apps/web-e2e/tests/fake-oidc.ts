import { createSign, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';

const issuer = 'http://127.0.0.1:8766';
const base64 = (value: string) => Buffer.from(value).toString('base64url');

// A minimal OpenID provider that signs the current user in without a form.
export async function startFakeProvider() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const user = { groups: ['media'] };
  let nonce = '';

  const sign = (claims: object) => {
    const content = `${base64('{"alg":"RS256"}')}.${base64(JSON.stringify(claims))}`;
    return `${content}.${createSign('RSA-SHA256').update(content).sign(privateKey, 'base64url')}`;
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', issuer);
    const json = (value: object) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(value));
    };
    if (url.pathname === '/.well-known/openid-configuration') {
      json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`,
        id_token_signing_alg_values_supported: ['RS256'],
      });
    } else if (url.pathname === '/keys') {
      json({ keys: [{ ...publicKey.export({ format: 'jwk' }), alg: 'RS256' }] });
    } else if (url.pathname === '/authorize') {
      nonce = url.searchParams.get('nonce') ?? '';
      const target = new URL(url.searchParams.get('redirect_uri') ?? '');
      target.search = `code=good&state=${url.searchParams.get('state')}`;
      response.writeHead(302, { Location: target.toString() }).end();
    } else {
      const now = Math.floor(Date.now() / 1000);
      const claims = {
        iss: issuer,
        aud: 'unifiarr',
        sub: 'carol',
        nonce,
        iat: now,
        exp: now + 600,
      };
      json({
        access_token: 'access',
        token_type: 'Bearer',
        id_token: sign({ ...claims, preferred_username: 'carol', groups: user.groups }),
      });
    }
  });
  await new Promise<void>((done) => server.listen(8766, '127.0.0.1', done));
  return { user, stop: () => new Promise((done) => server.close(done)) };
}
