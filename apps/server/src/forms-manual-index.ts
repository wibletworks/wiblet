// Review data only. Resolve the complete pin from an independently authorized
// release. Neither the package manifest nor a match here can activate a guide.
import type { PackageGuideReview } from '../../../internal/plugin/installation-manual.mts';

function forms(version: string, digest: string, use: string, build: string): PackageGuideReview {
  return { contract: 1, pin: { publisher: 'wiblet-works', id: 'forms', version, digest }, topics: [
    { topic: 'use', title: 'Using Forms', locale: 'en', path: 'guides/use.md', contracts: ['forms.read'],
      audience: ['editor', 'maintainer'], assets: [], related: [], digest: use },
    { topic: 'build', title: 'Building Forms', locale: 'en', path: 'guides/build.md', contracts: ['forms.send'],
      audience: ['developer', 'agent'], assets: [], related: [], digest: build },
  ] };
}
export const formsGuideReviews = [
  forms('1.0.4', 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd',
    'a5af2fb496be82bba4a7d2195ce7278bcadc9d389a7d61cafc6f80f5a93698ed',
    '72f56b321cf5ba2e354ea96093771d885927a1b71ada1df6c5d134781f48f2a4'),
  forms('1.1.1', '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01',
    'c0ab96f7cdeb650e68a11d98166afb7efde4010632c04dd1af50b3c6e5ef1903',
    'e419e7253909a95996b217a0be47d52b592e56161e4e1e20ae88b8e1b83c4aac'),
];
