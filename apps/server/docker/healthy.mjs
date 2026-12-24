// Healthy means it answers at the address people use, and has asked its database.
import { get } from 'node:http';
const request = get({ host: '127.0.0.1', port: 4320, path: '/api/setup', headers: { host: `127.0.0.1:${process.env.PORT}` }, timeout: 4000 }, r => process.exit(r.statusCode === 200 ? 0 : 1));
request.on('error', () => process.exit(1)).on('timeout', () => process.exit(1));
