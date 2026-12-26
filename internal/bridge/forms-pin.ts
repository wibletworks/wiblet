// Eligibility only. A release, signature, lease and grants remain specific to
// one digest. A package update needs a separate review and fresh approval.
export const forms110 = 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341';
export const forms111 = '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01';
export function testFormsPin(pin: { id: string; publisher: string; version: string; digest: string }) {
  return pin.id === 'forms' && pin.publisher === 'wiblet-works' &&
    ((pin.version === '1.1.0' && pin.digest === forms110) ||
     (pin.version === '1.1.1' && pin.digest === forms111));
}
