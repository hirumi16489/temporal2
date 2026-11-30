import { resolve } from 'node:path';
import { createSecurityCertificates } from './certificates';
try {
  const result = createSecurityCertificates(
    resolve(process.env.SECURITY_DEMO_DIR ?? '.data/security-native'),
  );
  console.log('Local demo certificates and client policy ready: ' + result.directory);
  console.log('Client A: personal mailbox only. Client B: room mailbox only.');
  console.log('Viewer: execution management and starts on configured workflow routes.');
  console.log('Build with npm run build:temporal-server, then start npm run dev:security');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
